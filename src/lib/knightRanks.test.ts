import { describe, expect, it } from 'vitest';
import { RANKS, RENOWN_STEP, rankFor, withRenown } from './knightRanks';

describe('knight ranks', () => {
  it('has twelve ranks, Peasant to Blade of the Board, each harder than the last', () => {
    expect(RANKS).toHaveLength(12);
    expect(RANKS[0].name).toBe('Peasant');
    expect(RANKS[11].name).toBe('Blade of the Board');
    expect(RANKS.map((r) => r.name)).toEqual([
      'Peasant', 'Page', 'Squire', 'Sellsword', 'Knight', 'Vanguard',
      'Banneret', 'Captain', 'Warden', 'Champion', 'Juggernaut', 'Blade of the Board',
    ]);
    // The number is the stable id translations key on.
    RANKS.forEach((r, i) => expect(r.n).toBe(i + 1));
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
    expect(r.current.name).toBe('Captain');
    expect(r.next?.name).toBe('Warden');
    expect(r.positionsToNext).toBe(403);
    expect(r.daysToNext).toBe(0);
  });

  it('reports progress as the slower of the two requirements', () => {
    const r = rankFor({ positions: 50, activeDays: 2 });
    expect(r.current.name).toBe('Page');
    // Positions halfway (50 of 25→75), days at the start (2 of 2→4).
    expect(r.fraction).toBe(0);
    const top = rankFor({ positions: 13000, activeDays: 9999 });
    expect(top.next).toBeNull();
    expect(top.fraction).toBe(0);
  });

  it('earns a Renown star every 2,000 positions past Blade of the Board, without end', () => {
    expect(RENOWN_STEP).toBe(2000);
    // Below the top rank there is no Renown, however many positions.
    expect(rankFor({ positions: 99999, activeDays: 300 }).renown).toBe(0);
    expect(rankFor({ positions: 99999, activeDays: 300 }).positionsToRenown).toBe(0);
    const at = (positions: number) => rankFor({ positions, activeDays: 365 });
    expect(at(13000).renown).toBe(0);
    expect(at(13000).positionsToRenown).toBe(2000);
    expect(at(14999).renown).toBe(0);
    expect(at(14999).positionsToRenown).toBe(1);
    expect(at(15000).renown).toBe(1);
    expect(at(15000).positionsToRenown).toBe(2000);
    expect(at(19500).renown).toBe(3);
    expect(at(19500).fraction).toBe(0.25);
    expect(at(13000 + 2000 * 250).renown).toBe(250);
    expect(at(15000).current.name).toBe('Blade of the Board');
  });

  it('writes the stars after the rank name only once there is one', () => {
    expect(withRenown('Blade of the Board', 0)).toBe('Blade of the Board');
    expect(withRenown('Blade of the Board', 3)).toBe('Blade of the Board ★3');
  });
});
