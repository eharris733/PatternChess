import { describe, expect, it } from 'vitest';
import { pieceCount } from './endgamesIntro';

describe('endgames first visit', () => {
  it('counts every piece on the board', () => {
    expect(pieceCount('7k/8/5K2/6Q1/8/8/8/8 w - - 0 60')).toBe(3);
    expect(pieceCount('r3k3/p7/8/8/8/8/P7/1R2K3 w - - 0 40')).toBe(6);
  });
});
