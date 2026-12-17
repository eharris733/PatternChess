import { describe, expect, it } from 'vitest';
import { fewestPieces, pieceCount } from './endgamesIntro';

describe('endgames first visit', () => {
  it('counts every piece on the board', () => {
    expect(pieceCount('7k/8/5K2/6Q1/8/8/8/8 w - - 0 60')).toBe(3);
    expect(pieceCount('r3k3/p7/8/8/8/8/P7/1R2K3 w - - 0 40')).toBe(6);
  });

  it('starts with the scenario that has the fewest pieces', () => {
    const rows = [
      { id: 'a', fen: 'r3k3/p7/8/8/8/8/P7/1R2K3 w - - 0 40' },
      { id: 'b', fen: '7k/8/5K2/6Q1/8/8/8/8 w - - 0 60' },
      { id: 'c', fen: 'r3k3/8/8/8/8/8/8/1R2K3 w - - 0 40' },
    ];
    expect(fewestPieces(rows, (r) => r.fen)?.id).toBe('b');
    expect(fewestPieces([], (r: { fen: string }) => r.fen)).toBeNull();
  });
});
