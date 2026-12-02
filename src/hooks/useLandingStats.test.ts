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
    expect(d).toEqual(snap);
  });
});
