import type { TimeControlCategory } from '../services/chessApiService';

/**
 * "Top N%" for the onboarding target-rating slider (item 1). Lichess's own
 * per-player percentile (`fetchLichessPercentile`) pins the curve at the
 * player's current rating; ratings around it follow a normal curve with the
 * typical spread of that pool. It is an estimate, so it's only shown for
 * Lichess players whose percentile Lichess reported, and the copy says
 * "about". Chess.com players get the slider without the label.
 */
export const POOL_SPREAD: Record<TimeControlCategory, number> = {
  bullet: 340,
  blitz: 330,
  rapid: 300,
  classical: 290,
};

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, error < 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Inverse of `normalCdf` by bisection (p in (0, 1)). */
export function normalQuantile(p: number): number {
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface RatingPool {
  mean: number;
  spread: number;
}

/** The pool's centre, from one player's rating and the share of players they beat (0–100). */
export function poolFromPercentile(rating: number, percentile: number, tc: TimeControlCategory): RatingPool {
  const spread = POOL_SPREAD[tc];
  const p = Math.min(99.9, Math.max(0.1, percentile)) / 100;
  return { mean: rating - normalQuantile(p) * spread, spread };
}

/** The share of the pool rated at or above `rating`, in percent. */
export function topPercent(pool: RatingPool, rating: number): number {
  return Math.max(0.1, (1 - normalCdf((rating - pool.mean) / pool.spread)) * 100);
}

/** "0.4" under 1%, else a whole number: "Top 12%". */
export function formatTopPercent(pct: number): string {
  return pct < 1 ? pct.toFixed(1) : String(Math.round(pct));
}

/** Bar heights (0–1) for the histogram behind the slider, `buckets` bars across `[from, to]`. */
export function poolHistogram(pool: RatingPool, from: number, to: number, buckets = 30): { rating: number; height: number }[] {
  const step = (to - from) / buckets;
  const peak = 1;
  return Array.from({ length: buckets }, (_, i) => {
    const rating = from + step * (i + 0.5);
    const z = (rating - pool.mean) / pool.spread;
    return { rating, height: Math.exp(-(z * z) / 2) / peak };
  });
}

/** The slider's range and starting point for a current rating (prototype: current → +700, starting at +100). */
export function targetRange(current: number): { min: number; max: number; start: number } {
  const base = Math.round(current / 10) * 10;
  return { min: base, max: base + 700, start: base + 100 };
}
