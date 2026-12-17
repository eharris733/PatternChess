import { describe, expect, it } from 'vitest';
import { positionGameIds } from './OpeningPositionGames';

const FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
// Same position, other move counters (a transposition).
const SAME = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 4 6';
const OTHER = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('positionGameIds', () => {
  it('collects the drill game plus every exit from the same position, once each', () => {
    const ids = positionGameIds(FEN, 'g1', [
      { fenBefore: FEN, gameIds: ['g2', 'g1'] },
      { fenBefore: SAME, gameIds: ['g3'] },
      { fenBefore: OTHER, gameIds: ['g9'] },
    ]);
    expect(ids).toEqual(['g1', 'g2', 'g3']);
  });

  it('works without a drill game', () => {
    expect(positionGameIds(FEN, null, [])).toEqual([]);
  });
});
