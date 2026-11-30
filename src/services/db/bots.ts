import { rpc } from '../../lib/api';

// Server side: functions/_shared/rpc/bots.ts (`bots.*`).

export interface BotRecord {
  bot_id: string;
  wins: number;
  losses: number;
  draws: number;
  beaten_at: string | null;
}

export interface BotProgress {
  progress: BotRecord[];
  beaten: string[];
}

export function getBotProgress(): Promise<BotProgress> {
  return rpc<BotProgress>('bots.progress');
}

export interface RecordedBotGame {
  gameId: string;
  firstWin: boolean;
  /** The villain this win opened, if any. */
  unlocked: string | null;
}

export function recordBotGame(args: {
  botId: string;
  userColor: 'white' | 'black';
  result: 'win' | 'loss' | 'draw';
  /** PGN movetext (SAN). */
  moves: string;
  playerName?: string | null;
}): Promise<RecordedBotGame> {
  return rpc<RecordedBotGame>('bots.recordGame', args);
}
