import type { Chess, Move, Square } from 'chess.js';

export interface Premove {
  from: string;
  to: string;
}

/**
 * Play a queued premove once it is the player's turn. Returns the move when
 * it is legal in the current position (a pawn reaching the last rank becomes
 * a queen, as on Lichess), or null — leaving the position untouched — when
 * the bot's reply made it illegal or it isn't `color`'s turn.
 */
export function applyPremove(chess: Chess, premove: Premove, color: 'white' | 'black'): Move | null {
  if ((chess.turn() === 'w') !== (color === 'white')) return null;
  const legal = chess
    .moves({ square: premove.from as Square, verbose: true })
    .find((m) => m.to === premove.to && (!m.promotion || m.promotion === 'q'));
  if (!legal) return null;
  return chess.move({ from: legal.from, to: legal.to, promotion: legal.promotion });
}
