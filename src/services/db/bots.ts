import { rpc } from '../../lib/api';
import { track } from '../../lib/analytics';
import { awardGold } from '../../state/goldStore';
import type { DuelAssist } from '../../lib/gold';

// Server side: functions/_shared/rpc/bots.ts (`bots.*`).

export interface BotRecord {
  bot_id: string;
  wins: number;
  losses: number;
  draws: number;
  beaten_at: string | null;
}

export interface StoryProgress {
  /** Current strength from rated games (Lichess scale), or null. */
  rating: { rating: number; platform: string; category: string | null; siteRating: number } | null;
  selfRating: number | null;
  dealAcceptedAt: string | null;
  /** Lifetime positions solved (sum of times_correct). */
  solved: number;
}

export interface BotProgress {
  progress: BotRecord[];
  beaten: string[];
  story: StoryProgress;
}

export function getBotProgress(): Promise<BotProgress> {
  return rpc<BotProgress>('bots.progress');
}

export interface RecordedBotGame {
  gameId: string;
  firstWin: boolean;
  /** The villain this win opened, if any. */
  unlocked: string | null;
  /** On a first win, the next bot in the pathway (even if a Supporter chapter keeps it closed). */
  next?: string | null;
  /** Gold this game paid: a first win (bot_win) or a repeat win (bot_repeat). */
  gold?: number;
  /** A repeat win: whether it paid (false once today's paid repeat wins are used up); null otherwise. */
  repeatPaid?: boolean | null;
}

export async function recordBotGame(args: {
  botId: string;
  userColor: 'white' | 'black';
  result: 'win' | 'loss' | 'draw';
  /** PGN movetext (SAN). */
  moves: string;
  playerName?: string | null;
  /** Story challengers: the rating it played at. */
  botElo?: number;
}): Promise<RecordedBotGame> {
  track('bot_game_finished', { bot: args.botId, result: args.result, story: args.botElo != null });
  const recorded = await rpc<RecordedBotGame>('bots.recordGame', args);
  if (recorded?.gold) awardGold(recorded.firstWin ? 'bot_win' : 'bot_repeat', recorded.gold);
  return recorded;
}

export function setStorySelfRating(rating: number): Promise<{ selfRating: number }> {
  return rpc('bots.setSelfRating', { rating });
}

export function acceptApollyonDeal(): Promise<{ dealAcceptedAt: string }> {
  return rpc('bots.acceptDeal');
}

/**
 * Pays for help in a campaign duel (bots.buyAssist): a hint or a take-back at
 * DUEL_ASSIST_PRICES. Throws ApiError `short` when the balance doesn't cover
 * it. `charged` is 0 when this moment was already paid for.
 */
export async function buyDuelAssist(args: { botId: string; kind: DuelAssist; gameKey: string; ply: number }): Promise<{ charged: number; balance: number }> {
  const d = await rpc<{ charged: number; balance: number }>('bots.buyAssist', args);
  return { charged: Number(d?.charged ?? 0), balance: Number(d?.balance ?? 0) };
}
