import { describe, expect, it } from 'vitest';
import { defaultPicks, importTimeControls, mainTimeControl, type TimeControlRating } from './playerRatings';

const ratings: TimeControlRating[] = [
  { tc: 'bullet', rating: 1807, games: 7484 },
  { tc: 'blitz', rating: 1765, games: 12034 },
  { tc: 'rapid', rating: 1837, games: 968 },
  { tc: 'classical', rating: null, games: 0 },
];

describe('playerRatings helpers', () => {
  it('pre-selects the most played time control', () => {
    expect(defaultPicks(ratings)).toEqual(['blitz']);
    expect(defaultPicks([{ tc: 'rapid', rating: null, games: 0 }])).toEqual([]);
  });

  it('asks the target question about the most played pick', () => {
    expect(mainTimeControl(ratings, ['rapid', 'bullet'])).toBe('bullet');
    expect(mainTimeControl([], ['rapid'])).toBe('rapid');
  });

  it("imports chess.com's long games with its rapid tile", () => {
    expect(importTimeControls('chesscom', ['rapid'])).toEqual(['rapid', 'classical']);
    expect(importTimeControls('lichess', ['rapid'])).toEqual(['rapid']);
  });
});
