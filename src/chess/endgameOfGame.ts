import { Chess } from 'chess.js';
import { classifyEndgameType, type EndgameType } from './endgameType';
import { pieceCounts, type PieceCounts } from './material';

/**
 * Which endgame a game came to, and whether the player was ahead, level or
 * behind in material when it started. Stored on the game as "rook:level"
 * (`games.endgame`, migration 0031), 'none' when it never got to one. From
 * the moves alone, no engine.
 */

export type EndgameStart = 'level' | 'ahead' | 'behind';

/** Plies a position must keep its type, so a trade in progress isn't read as an ending. */
const STABLE_PLIES = 4;
/** Pieces besides kings and pawns, both sides together, that still make an endgame. */
const MAX_PIECES = 4;
const VALUE: PieceCounts = { p: 1, n: 3, b: 3, r: 5, q: 9 };

const points = (c: PieceCounts) => c.p * VALUE.p + c.n * VALUE.n + c.b * VALUE.b + c.r * VALUE.r + c.q * VALUE.q;

/** The ending's type, or null while too many pieces are left. */
function endingType(fen: string): EndgameType | null {
  const { white, black } = pieceCounts(fen);
  const pieces = [white, black].reduce((n, c) => n + c.n + c.b + c.r + c.q, 0);
  if (pieces > MAX_PIECES) return null;
  const type = classifyEndgameType(fen);
  return type === 'mixed' ? null : type;
}

/** The stored value for a list of positions, from the player's side. */
export function endgameOfFens(fens: readonly string[], userColor: 'white' | 'black'): string {
  for (let i = 0; i + STABLE_PLIES < fens.length; i++) {
    const type = endingType(fens[i]);
    if (!type) continue;
    if (!fens.slice(i + 1, i + 1 + STABLE_PLIES).every((f) => endingType(f) === type)) continue;
    const { white, black } = pieceCounts(fens[i + STABLE_PLIES]);
    const diff = (points(white) - points(black)) * (userColor === 'white' ? 1 : -1);
    return `${type}:${diff === 0 ? 'level' : diff > 0 ? 'ahead' : 'behind'}`;
  }
  return 'none';
}

/** Same from a PGN; null when it can't be judged yet (no side), 'none' when it can't be replayed. */
export function endgameOfPgn(pgn: string, userColor: string | null | undefined): string | null {
  if (userColor !== 'white' && userColor !== 'black') return null;
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    return endgameOfFens(chess.history({ verbose: true }).map((m) => m.after), userColor);
  } catch {
    return 'none';
  }
}
