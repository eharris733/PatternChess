import { rpc } from '../../lib/api';
import type { Brilliance, BrillianceInsert } from '../../models/brilliance';

// Server side: functions/_shared/rpc/vault.ts (`brilliancies.*`), scoped to the session user.

interface BrillianceRow {
  id: string;
  game_id: string;
  ply: number;
  fen: string;
  played_uci: string;
  played_san: string;
  best_uci: string | null;
  eval_before: number;
  eval_after: number;
  sacrifice_pawns: number;
  class: 'brilliant' | 'great';
  source: 'analysis' | 'review';
  created_at: string;
}

function fromRow(r: BrillianceRow): Brilliance {
  return {
    id: r.id,
    gameId: r.game_id,
    ply: r.ply,
    fen: r.fen,
    playedUci: r.played_uci,
    playedSan: r.played_san,
    bestUci: r.best_uci,
    evalBefore: r.eval_before,
    evalAfter: r.eval_after,
    sacrificePawns: r.sacrifice_pawns,
    cls: r.class === 'great' ? 'great' : 'brilliant',
    source: r.source === 'review' ? 'review' : 'analysis',
    createdAt: new Date(r.created_at),
  };
}

/** Every Brilliant / Great move of the player's, newest first. */
export async function getBrilliancies(): Promise<Brilliance[]> {
  const rows = await rpc<BrillianceRow[]>('brilliancies.list');
  return (rows ?? []).map(fromRow);
}

/** Save found moves (200 per call); rows for games that aren't the player's are dropped server-side. */
export async function upsertBrilliancies(rows: readonly BrillianceInsert[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    await rpc('brilliancies.upsertMany', { rows: rows.slice(i, i + 200) });
  }
}

/** A review re-run: forget the review's earlier finds for this game before saving the new ones. */
export async function clearReviewBrilliancies(gameId: string): Promise<void> {
  await rpc('brilliancies.clearGame', { gameId });
}
