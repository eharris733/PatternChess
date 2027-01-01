import { describe, expect, it } from 'vitest';
import { RANKS, rankFor } from './ranks';

describe('knight ranks', () => {
  it('has twelve ranks, Peasant to Blade of the Board, each harder than the last', () => {
    expect(RANKS).toHaveLength(12);
    expect(RANKS[0].name).toBe('Peasant');
    expect(RANKS[11].name).toBe('Blade of the Board');
    for (let i = 1; i < RANKS.length; i++) {
      expect(RANKS[i].positions).toBeGreaterThan(RANKS[i - 1].positions);
      expect(RANKS[i].activeDays).toBeGreaterThan(RANKS[i - 1].activeDays);
    }
    // Roughly exponential: each step at least 1.5x the last from rank 3 on.
    for (let i = 3; i < RANKS.length; i++) expect(RANKS[i].positions / RANKS[i - 1].positions).toBeGreaterThan(1.5);
  });

  it('needs both positions and days', () => {
    expect(rankFor({ positions: 0, activeDays: 0 }).current.name).toBe('Peasant');
    expect(rankFor({ positions: 30, activeDays: 1 }).current.name).toBe('Peasant');
    expect(rankFor({ positions: 30, activeDays: 2 }).current.name).toBe('Page');
    expect(rankFor({ positions: 20, activeDays: 50 }).current.name).toBe('Peasant');
  });

  it('puts the most-trained player at launch (2,597 positions, 157 days) on rank 8', () => {
    const r = rankFor({ positions: 2597, activeDays: 157 });
    expect(r.number).toBe(8);
    expect(r.current.name).toBe('Knight Banneret');
    expect(r.next?.name).toBe('Exalted Knight');
    expect(r.positionsToNext).toBe(403);
    expect(r.daysToNext).toBe(0);
  });

  it('reports progress as the slower of the two requirements', () => {
    const r = rankFor({ positions: 50, activeDays: 2 });
    expect(r.current.name).toBe('Page');
    // Positions halfway (50 of 25→75), days at the start (2 of 2→4).
    expect(r.fraction).toBe(0);
    const top = rankFor({ positions: 99999, activeDays: 9999 });
    expect(top.next).toBeNull();
    expect(top.fraction).toBe(1);
  });
});
