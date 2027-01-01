/** A Brilliant or Great move from one of the player's games (D1 `brilliancies`). */
export interface Brilliance {
  id: string;
  gameId: string;
  /** 0-based ply: the move from position `ply` to `ply + 1`. */
  ply: number;
  fen: string;
  playedUci: string;
  playedSan: string;
  bestUci: string | null;
  /** Eval of `fen`, side to move (= the player). */
  evalBefore: number;
  /** Eval after the move, side to move (= the opponent). */
  evalAfter: number;
  sacrificePawns: number;
  cls: 'brilliant' | 'great';
  source: 'analysis' | 'review';
  createdAt: Date;
}

/** The row `brilliancies.upsertMany` takes. */
export interface BrillianceInsert {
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
}

/** Whose move it was in `fen`. */
export function brillianceSide(b: Pick<Brilliance, 'fen'>): 'white' | 'black' {
  return b.fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** "23. Nxf7" / "23… Nxf7": the move as it reads in the game. */
export function brillianceMoveText(b: Pick<Brilliance, 'fen' | 'ply' | 'playedSan'>): string {
  const n = Math.floor(b.ply / 2) + 1;
  return brillianceSide(b) === 'white' ? `${n}. ${b.playedSan}` : `${n}… ${b.playedSan}`;
}
