import { describe, expect, it } from 'vitest';
import { brillianceMoveText } from './brilliance';

describe('brillianceMoveText', () => {
  it('numbers White and Black moves the way the game reads', () => {
    expect(brillianceMoveText({ fen: '8/8/8/8/8/8/8/8 w - - 0 11', ply: 20, playedSan: 'Bxf7+' })).toBe('11. Bxf7+');
    expect(brillianceMoveText({ fen: '8/8/8/8/8/8/8/8 b - - 0 16', ply: 31, playedSan: 'Nxe4' })).toBe('16… Nxe4');
  });
});
