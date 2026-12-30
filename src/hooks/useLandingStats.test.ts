import { describe, expect, it } from 'vitest';
import { displayLandingStats } from './useLandingStats';

const snap = { positionsReviewed: 11860, eloGained: 7304, computedAt: '2026-11-30T00:00:00.000Z' };

describe('displayLandingStats', () => {
  it('shows the snapshot when live data is missing (loading, error, null payload)', () => {
    expect(displayLandingStats(undefined, snap)).toBe(snap);
    expect(displayLandingStats(null, snap)).toBe(snap);
  });

  it('takes higher live totals', () => {
    expect(displayLandingStats({ positionsReviewed: 12000, eloGained: 7400, computedAt: 'live' }, snap)).toEqual({
      positionsReviewed: 12000,
      eloGained: 7400,
      eloRule: 1,
      computedAt: 'live',
    });
  });

  it('never shows a live total below the snapshot', () => {
    const d = displayLandingStats({ positionsReviewed: 6781, eloGained: 9000, computedAt: 'live' }, snap);
    expect(d.positionsReviewed).toBe(11860);
    expect(d.eloGained).toBe(9000);
  });

  it('ignores invalid live values', () => {
    const d = displayLandingStats({ positionsReviewed: Number.NaN, eloGained: -5, computedAt: '' }, snap);
    expect(d).toEqual({ ...snap, eloRule: 1 });
  });

  describe('Elo rule versions', () => {
    const newSnap = { positionsReviewed: 17531, eloGained: 6251, eloRule: 2, computedAt: 'build' };

    it('a live number under a newer rule replaces an old-rule snapshot, even when lower', () => {
      const d = displayLandingStats({ positionsReviewed: 17600, eloGained: 6300, eloRule: 2, computedAt: 'live' }, snap);
      expect(d.eloGained).toBe(6300);
      expect(d.eloRule).toBe(2);
      expect(d.positionsReviewed).toBe(17600);
    });

    it('an old-rule live number (a server cache from before the deploy) never beats a new-rule snapshot', () => {
      const d = displayLandingStats({ positionsReviewed: 17531, eloGained: 10176, computedAt: 'live' }, newSnap);
      expect(d.eloGained).toBe(6251);
      expect(d.eloRule).toBe(2);
    });

    it('the same rule keeps the high-water mark', () => {
      expect(displayLandingStats({ positionsReviewed: 1, eloGained: 6000, eloRule: 2, computedAt: 'l' }, newSnap).eloGained).toBe(6251);
      expect(displayLandingStats({ positionsReviewed: 1, eloGained: 6400, eloRule: 2, computedAt: 'l' }, newSnap).eloGained).toBe(6400);
    });
  });
});
