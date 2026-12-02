import type { Blunder } from '../../models/blunder';

/**
 * The side the player moves in a drill: whoever is to move in the stored
 * position. This one value orients the board, sets the movable colour and
 * words the "White/Black to play" prompt, so the three can never disagree.
 * The FEN is the source of truth; the stored `side_to_move` column is only a
 * fallback for a FEN without a side field.
 */
export function drillSide(blunder: Pick<Blunder, 'fen' | 'sideToMove'>): 'white' | 'black' {
  const turn = blunder.fen.trim().split(/\s+/)[1];
  if (turn === 'w') return 'white';
  if (turn === 'b') return 'black';
  return blunder.sideToMove === 'white' ? 'white' : 'black';
}
