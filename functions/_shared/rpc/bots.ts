import { Chess } from 'chess.js';
import { grantEarnedGear } from '../earnedGear';
import { awardGold, goldBalance, payOrSkip, spendGold } from '../gold';
import { localDay } from './admin';
import { DUEL_ASSIST_PRICES, REPEAT_WINS_PER_DAY, type DuelAssist } from '../../../src/lib/gold';
import { BOTS, botById } from '../../../src/bots/roster';
import {
  STORY,
  STORY_BOTS,
  dealOffered,
  isAnyBotUnlocked,
  isStoryBotUnlocked,
  pathwayOfBot,
  storyBotById,
  storyIndex,
} from '../../../src/bots/pathways';
import { currentRating, SELF_RATING_MAX, SELF_RATING_MIN, type CurrentRating, type RatedGameRow } from '../../../src/bots/playerStrength';
import { ELO_MAX, ELO_MIN } from '../../../src/bots/strength';
import { all, batch, first, insertStmt, nowIso, run, scalar, stmt, uuid } from '../db';
import { hasSupporterPerks } from '../supporterGrants';
import { argNumber, argOptString, argString, badRequest, conflict, forbidden, userRpc, type RpcRegistry } from './core';

/**
 * Play's two pathways (src/bots/pathways.ts): the Checkham City ladder and
 * the Lord of the Board story. Progress per bot and finished games. A finished game becomes an ordinary `games` row (platform 'pgn',
 * external id `bot:<uuid>`) so analysis, blunders and the plan's Play step
 * treat it like any other game, plus a `bot_games` row and the villain's
 * `bot_progress`.
 *
 * Authorization lives here: the villain must be open for this player (the
 * ladder, or supporter perks), the PGN must replay legally, and the result
 * must agree with it — a win needs the villain checkmated on the board; an
 * unfinished game can only be a resignation (loss) or an agreed draw.
 */

const MAX_PGN = 20_000;
const STORY_ID = STORY.id;

interface StoryStateRow {
  self_rating: number | null;
  deal_accepted_at: string | null;
}

export interface StoryProgress {
  /** The player's current strength from their rated games (Lichess scale), or null. */
  rating: CurrentRating | null;
  /** Picked in the prologue by a player with no rated games. */
  selfRating: number | null;
  dealAcceptedAt: string | null;
  /** Lifetime positions solved: sum(times_correct), the leaderboard's "solved". */
  solved: number;
}

async function storyProgress(db: D1Database, userId: string): Promise<StoryProgress> {
  const [rows, state, solved] = await Promise.all([
    all<RatedGameRow>(
      db,
      `SELECT platform, time_category AS category, user_rating, played_at FROM games
       WHERE user_id = ? AND rated = 1 AND user_rating IS NOT NULL AND platform IN ('lichess', 'chess.com')
       ORDER BY played_at DESC LIMIT 100`,
      [userId],
    ),
    first<StoryStateRow>(db, 'SELECT self_rating, deal_accepted_at FROM story_state WHERE user_id = ? AND pathway_id = ?', [userId, STORY_ID]),
    scalar<number>(db, 'SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?', [userId]),
  ]);
  return {
    rating: currentRating(rows),
    selfRating: state?.self_rating ?? null,
    dealAcceptedAt: state?.deal_accepted_at ?? null,
    solved: Number(solved) || 0,
  };
}

/** A recordable opponent from either pathway. */
function opponentFor(botId: string): { id: string; name: string; elo: number | null } | null {
  const ladder = botById(botId);
  if (ladder) return { id: ladder.id, name: ladder.name, elo: ladder.elo };
  const story = storyBotById(botId);
  if (story) return { id: story.id, name: story.name, elo: null };
  return null;
}

interface ProgressRow {
  bot_id: string;
  wins: number;
  losses: number;
  draws: number;
  beaten_at: string | null;
}

async function beatenSet(db: D1Database, userId: string): Promise<Set<string>> {
  const rows = await all<{ bot_id: string }>(
    db,
    'SELECT bot_id FROM bot_progress WHERE user_id = ? AND beaten_at IS NOT NULL',
    [userId],
  );
  return new Set(rows.map((r) => r.bot_id));
}

/** Replays SAN or UCI moves from the PGN's movetext; throws on anything illegal. */
function replay(pgn: string): Chess {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    throw badRequest('That game does not replay');
  }
  return chess;
}

export type BotResult = 'win' | 'loss' | 'draw';

/** Whether `result` (from the player's side) agrees with the final position. */
export function resultMatchesBoard(chess: Chess, userColor: 'white' | 'black', result: BotResult): boolean {
  if (chess.isCheckmate()) {
    // The side to move is mated.
    const userMated = (chess.turn() === 'w') === (userColor === 'white');
    return result === (userMated ? 'loss' : 'win');
  }
  if (chess.isDraw() || chess.isStalemate()) return result === 'draw';
  // Not over: a resignation or an agreed draw.
  return result === 'loss' || result === 'draw';
}

function pgnResult(userColor: 'white' | 'black', result: BotResult): string {
  if (result === 'draw') return '1/2-1/2';
  const whiteWon = (result === 'win') === (userColor === 'white');
  return whiteWon ? '1-0' : '0-1';
}

export const handlers: RpcRegistry = {
  /** Every bot's record for this player, who's beaten, and the story state. */
  'bots.progress': userRpc(async (ctx) => {
    const [rows, story] = await Promise.all([
      all<ProgressRow>(
        ctx.db,
        'SELECT bot_id, wins, losses, draws, beaten_at FROM bot_progress WHERE user_id = ?',
        [ctx.user.id],
        'bot_progress',
      ),
      storyProgress(ctx.db, ctx.user.id),
    ]);
    return { progress: rows, beaten: rows.filter((r) => r.beaten_at).map((r) => r.bot_id), story };
  }),

  /**
   * A finished game against a bot → games + bot_games + bot_progress.
   * Story games also store the rating the challenger played at (`botElo`,
   * computed by the client from bots.progress; clamped here, a label only).
   */
  'bots.recordGame': userRpc(async (ctx, args) => {
    const botId = argString(args, 'botId');
    const bot = opponentFor(botId);
    if (!bot) throw badRequest('Unknown bot');
    const userColor = argString(args, 'userColor');
    if (userColor !== 'white' && userColor !== 'black') throw badRequest('userColor must be white or black');
    const result = argString(args, 'result') as BotResult;
    if (!['win', 'loss', 'draw'].includes(result)) throw badRequest('result must be win, loss or draw');
    const moves = argString(args, 'moves');
    if (moves.length > MAX_PGN) throw badRequest('Game too long');
    const playerName = argOptString(args, 'playerName') ?? 'You';
    const story = pathwayOfBot(botId) === 'lord-of-the-board';
    let botElo: number | null = bot.elo;
    if (story) {
      const raw = args.botElo;
      if (typeof raw !== 'number' || !Number.isFinite(raw)) throw badRequest('botElo must be a number');
      botElo = Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(raw)));
    }

    const beaten = await beatenSet(ctx.db, ctx.user.id);
    const supporter = await hasSupporterPerks(ctx.db, ctx.user.id);
    if (!isAnyBotUnlocked(botId, beaten, supporter)) throw forbidden('locked');

    const chess = replay(moves);
    if (!resultMatchesBoard(chess, userColor, result)) throw badRequest('Result does not match the board');

    const now = nowIso();
    const date = now.slice(0, 10).replace(/-/g, '.');
    const white = userColor === 'white' ? playerName : bot.name;
    const black = userColor === 'white' ? bot.name : playerName;
    const res = pgnResult(userColor, result);
    const event = story ? `${STORY.title}: ${bot.name}` : `PatternChess vs ${bot.name}`;
    // A clean PGN with headers the analysis and the Vault can read.
    const movetext = chess.pgn().replace(/^(\[.*\]\s*)*/m, '').trim().replace(/\s*(\*|1-0|0-1|1\/2-1\/2)$/, '');
    const pgn =
      `[Event "${event}"]\n[Site "https://patternchess.com/play/${bot.id}"]\n[Date "${date}"]\n` +
      `[White "${white}"]\n[Black "${black}"]\n[Result "${res}"]\n\n${movetext} ${res}\n`;

    const gameId = uuid();
    const plies = chess.history().length;
    const won = result === 'win';
    await batch(ctx.db, [
      insertStmt(ctx.db, 'games', {
        id: gameId,
        user_id: ctx.user.id,
        platform: 'pgn',
        username: playerName,
        opponent: bot.name,
        pgn,
        time_control: null,
        rated: false,
        result: res,
        played_at: now,
        created_at: now,
        user_color: userColor,
        opponent_rating: botElo,
        total_plies: plies,
        external_game_id: `bot:${gameId}`,
      }),
      insertStmt(ctx.db, 'bot_games', {
        game_id: gameId,
        user_id: ctx.user.id,
        bot_id: botId,
        result,
        user_color: userColor,
        created_at: now,
        bot_elo: story ? botElo : null,
      }),
      stmt(
        ctx.db,
        `INSERT INTO bot_progress (user_id, bot_id, wins, losses, draws, beaten_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, bot_id) DO UPDATE SET
           wins = wins + excluded.wins,
           losses = losses + excluded.losses,
           draws = draws + excluded.draws,
           beaten_at = COALESCE(bot_progress.beaten_at, excluded.beaten_at),
           updated_at = excluded.updated_at`,
        [ctx.user.id, botId, won ? 1 : 0, result === 'loss' ? 1 : 0, result === 'draw' ? 1 : 0, won ? now : null, now],
      ),
    ]);
    const firstWin = won && !beaten.has(botId);
    let next: string | null = null;
    if (story) {
      const i = storyIndex(botId);
      next = i + 1 < STORY_BOTS.length ? STORY_BOTS[i + 1].id : null;
    } else {
      const i = BOTS.findIndex((b) => b.id === botId);
      next = i + 1 < BOTS.length ? BOTS[i + 1].id : null;
    }
    const nowBeaten = new Set(beaten);
    if (won) nowBeaten.add(botId);
    // A bot's first defeat pays once (src/lib/gold.ts bot_win); a repeat win
    // pays bot_repeat, at most REPEAT_WINS_PER_DAY a local day (the player's
    // stored timezone, so the client can't pick the date). The ref carries
    // that date and the game id: one game never pays twice.
    let gold = 0;
    let repeat = false;
    // A story win can earn armory gear (the old avatar's story skins, src/lib/equipment.ts `earned`).
    let gear: string[] = [];
    // The game is already saved: a failed payout never fails it.
    if (firstWin) {
      gold = await payOrSkip(async () => (await awardGold(ctx.db, ctx.user.id, { reason: 'bot_win', ref: botId })).amount, 0);
      if (story) gear = await payOrSkip(() => grantEarnedGear(ctx.db, ctx.user.id), []);
    } else if (won) {
      const tz = await scalar<string>(ctx.db, 'SELECT timezone FROM profiles WHERE id = ?', [ctx.user.id]);
      const day = localDay(new Date(), tz);
      gold = await payOrSkip(
        async () =>
          (
            await awardGold(ctx.db, ctx.user.id, {
              reason: 'bot_repeat',
              ref: `${day}:${gameId}`,
              dailyCap: { prefix: `${day}:`, max: REPEAT_WINS_PER_DAY },
            })
          ).amount,
        0,
      );
      repeat = true;
    }
    return {
      gameId,
      firstWin,
      gold,
      gear,
      // A repeat win: whether it paid (false once today's paid repeat wins are used up).
      repeatPaid: repeat ? gold > 0 : null,
      // The bot this win opened for this player (a supporter-only chapter stays closed to free players).
      unlocked: firstWin && next && isAnyBotUnlocked(next, nowBeaten, supporter) ? next : null,
      next: firstWin ? next : null,
    };
  }),

  /**
   * Paid help in a campaign duel (2027-01-01): `{ botId, kind: 'hint' |
   * 'takeBack', gameKey, ply }` charges DUEL_ASSIST_PRICES[kind] with the
   * guarded spendGold, once per game and ply (ref `<botId>:<gameKey>:<ply>`),
   * so a retried call never charges twice. Story challengers only (the
   * campaign), and only one open to this player. 409 `short` when the balance
   * doesn't cover it. The hint itself is the client's engine: gold is the gate.
   */
  'bots.buyAssist': userRpc(async (ctx, args) => {
    const botId = argString(args, 'botId');
    if (!storyBotById(botId)) throw badRequest('Campaign duels only', 'not_campaign');
    const kind = argString(args, 'kind');
    if (kind !== 'hint' && kind !== 'takeBack') throw badRequest('kind must be hint or takeBack');
    const gameKey = argString(args, 'gameKey');
    if (!/^[A-Za-z0-9-]{8,64}$/.test(gameKey)) throw badRequest('bad gameKey');
    const ply = argNumber(args, 'ply');
    if (!Number.isInteger(ply) || ply < 0 || ply > 1000) throw badRequest('bad ply');
    const [beaten, supporter] = await Promise.all([beatenSet(ctx.db, ctx.user.id), hasSupporterPerks(ctx.db, ctx.user.id)]);
    if (!isStoryBotUnlocked(botId, beaten, supporter)) throw forbidden('locked');
    const cost = DUEL_ASSIST_PRICES[kind as DuelAssist];
    const reason = kind === 'hint' ? 'duel_hint' : 'duel_takeback';
    const ref = `${botId}:${gameKey}:${ply}`;
    const paid = await first<{ n: number }>(ctx.db, 'SELECT 1 AS n FROM gold_ledger WHERE user_id = ? AND reason = ? AND ref = ?', [ctx.user.id, reason, ref]);
    if (!paid && !(await spendGold(ctx.db, ctx.user.id, { reason, ref, cost }))) throw conflict('not enough gold', 'short');
    return { charged: paid ? 0 : cost, balance: await goldBalance(ctx.db, ctx.user.id) };
  }),

  /** The strength a player with no rated games picked in the prologue. */
  'bots.setSelfRating': userRpc(async (ctx, args) => {
    const rating = Math.round(argNumber(args, 'rating'));
    if (rating < SELF_RATING_MIN || rating > SELF_RATING_MAX) throw badRequest('rating out of range');
    const now = nowIso();
    await run(
      ctx.db,
      `INSERT INTO story_state (user_id, pathway_id, self_rating, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, pathway_id) DO UPDATE SET self_rating = excluded.self_rating, updated_at = excluded.updated_at`,
      [ctx.user.id, STORY_ID, rating, now],
    );
    return { selfRating: rating };
  }),

  /**
   * Apollyon's deal: offered to a supporter who has beaten Lady Imatra and
   * not yet Apollyon. Idempotent (the first acceptance time is kept). Its
   * rewards unlock at STORY.deal.positions lifetime positions solved.
   */
  'bots.acceptDeal': userRpc(async (ctx) => {
    const beaten = await beatenSet(ctx.db, ctx.user.id);
    const supporter = await hasSupporterPerks(ctx.db, ctx.user.id);
    if (beaten.has(STORY.deal.botId)) throw conflict('already_beaten');
    if (!dealOffered(beaten, supporter)) throw forbidden('not_offered');
    const now = nowIso();
    await run(
      ctx.db,
      `INSERT INTO story_state (user_id, pathway_id, deal_accepted_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, pathway_id) DO UPDATE SET
         deal_accepted_at = COALESCE(story_state.deal_accepted_at, excluded.deal_accepted_at),
         updated_at = excluded.updated_at`,
      [ctx.user.id, STORY_ID, now, now],
    );
    const row = await first<StoryStateRow>(ctx.db, 'SELECT self_rating, deal_accepted_at FROM story_state WHERE user_id = ? AND pathway_id = ?', [
      ctx.user.id,
      STORY_ID,
    ]);
    return { dealAcceptedAt: row?.deal_accepted_at ?? now };
  }),
};
