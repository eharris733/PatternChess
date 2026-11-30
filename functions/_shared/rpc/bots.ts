import { Chess } from 'chess.js';
import { BOTS, botById, isBotUnlocked } from '../../../src/bots/roster';
import { all, batch, insertStmt, nowIso, stmt, uuid } from '../db';
import { hasSupporterPerks } from '../supporterGrants';
import { argOptString, argString, badRequest, forbidden, userRpc, type RpcRegistry } from './core';

/**
 * The bot ladder (src/bots/roster.ts): progress per villain and finished
 * games. A finished game becomes an ordinary `games` row (platform 'pgn',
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
  /** Every villain's record for this player, plus who's beaten. */
  'bots.progress': userRpc(async (ctx) => {
    const rows = await all<ProgressRow>(
      ctx.db,
      'SELECT bot_id, wins, losses, draws, beaten_at FROM bot_progress WHERE user_id = ?',
      [ctx.user.id],
      'bot_progress',
    );
    return { progress: rows, beaten: rows.filter((r) => r.beaten_at).map((r) => r.bot_id) };
  }),

  /** A finished game against a villain → games + bot_games + bot_progress. Returns the game id. */
  'bots.recordGame': userRpc(async (ctx, args) => {
    const botId = argString(args, 'botId');
    const bot = botById(botId);
    if (!bot) throw badRequest('Unknown bot');
    const userColor = argString(args, 'userColor');
    if (userColor !== 'white' && userColor !== 'black') throw badRequest('userColor must be white or black');
    const result = argString(args, 'result') as BotResult;
    if (!['win', 'loss', 'draw'].includes(result)) throw badRequest('result must be win, loss or draw');
    const moves = argString(args, 'moves');
    if (moves.length > MAX_PGN) throw badRequest('Game too long');
    const playerName = argOptString(args, 'playerName') ?? 'You';

    const beaten = await beatenSet(ctx.db, ctx.user.id);
    const supporter = await hasSupporterPerks(ctx.db, ctx.user.id);
    if (!isBotUnlocked(botId, beaten, supporter)) throw forbidden('locked');

    const chess = replay(moves);
    if (!resultMatchesBoard(chess, userColor, result)) throw badRequest('Result does not match the board');

    const now = nowIso();
    const date = now.slice(0, 10).replace(/-/g, '.');
    const white = userColor === 'white' ? playerName : bot.name;
    const black = userColor === 'white' ? bot.name : playerName;
    const res = pgnResult(userColor, result);
    // A clean PGN with headers the analysis and the Vault can read.
    const movetext = chess.pgn().replace(/^(\[.*\]\s*)*/m, '').trim().replace(/\s*(\*|1-0|0-1|1\/2-1\/2)$/, '');
    const pgn =
      `[Event "PatternChess vs ${bot.name}"]\n[Site "https://patternchess.com/play/${bot.id}"]\n[Date "${date}"]\n` +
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
        opponent_rating: bot.elo,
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
    const nextIdx = BOTS.findIndex((b) => b.id === botId) + 1;
    return {
      gameId,
      firstWin,
      unlocked: firstWin && nextIdx < BOTS.length ? BOTS[nextIdx].id : null,
    };
  }),
};
