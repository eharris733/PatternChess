import { describe, expect, it } from 'vitest';
import { CHESSCOM_POOL, formatTopPercent, normalCdf, normalQuantile, poolFromPercentile, poolHistogram, targetRange, topPercent } from './ratingTarget';

describe('ratingTarget', () => {
  it('normalQuantile inverts normalCdf', () => {
    for (const p of [0.05, 0.3, 0.5, 0.788, 0.99]) expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 5);
  });

  it("pins the pool at the player's own percentile", () => {
    // Lichess: 1765 blitz beats 78.8% of players, so about 21% are at or above it.
    const pool = poolFromPercentile(1765, 78.8, 'blitz');
    expect(topPercent(pool, 1765)).toBeCloseTo(21.2, 1);
    expect(topPercent(pool, 1950)).toBeLessThan(topPercent(pool, 1765));
    expect(topPercent(pool, 3400)).toBeGreaterThanOrEqual(0.1);
  });

  it('estimates Chess.com percentiles close to the ones its players report', () => {
    expect(topPercent(CHESSCOM_POOL.rapid, 1000)).toBeCloseTo(20.7, 0);
    expect(topPercent(CHESSCOM_POOL.rapid, 1200)).toBeGreaterThan(9);
    expect(topPercent(CHESSCOM_POOL.rapid, 1200)).toBeLessThan(15);
    expect(topPercent(CHESSCOM_POOL.rapid, 1800)).toBeLessThan(1);
  });

  it('formats small shares with a decimal', () => {
    expect(formatTopPercent(12.4)).toBe('12');
    expect(formatTopPercent(0.43)).toBe('0.4');
  });

  it('starts the slider 100 above the current rating, up to 700 above', () => {
    expect(targetRange(1764)).toEqual({ min: 1760, max: 2460, start: 1860 });
  });

  it('draws the histogram peak at the pool centre', () => {
    const bars = poolHistogram({ mean: 1500, spread: 300 }, 900, 2100, 12);
    const top = bars.reduce((a, b) => (b.height > a.height ? b : a));
    expect(Math.abs(top.rating - 1500)).toBeLessThanOrEqual(50);
  });
});
