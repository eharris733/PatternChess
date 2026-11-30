import type { Chess } from 'chess.js';
import type { LegalMove } from './maiaPolicy';

/** chess.js legal moves in the shape the Maia policy needs. */
export function legalMovesFor(chess: Chess): LegalMove[] {
  return chess.moves({ verbose: true }).map((m) => ({
    uci: m.from + m.to + (m.promotion ?? ''),
    castle: m.flags.includes('k') || m.flags.includes('q'),
    piece: m.piece,
    capture: m.flags.includes('c') || m.flags.includes('e'),
    check: m.san.includes('+') || m.san.includes('#'),
  }));
}
