import { useMemo } from 'react';
import { useGames } from './useGames';
import { useAuth } from '../auth/useAuth';
import type { GameRecord } from '../models/gameRecord';
import type { TimeControlCategory } from '../services/chessApiService';
import { countedRange, ratingPool, RATING_POOLS, type RatingPlatform, type RatingPool } from '../lib/ratingPool';

export type { RatingPlatform } from '../lib/ratingPool';

export interface RatingSeriesPoint {
  /** Time the rated game was played. */
  at: Date;
  rating: number;
}

export interface PlatformSeries {
  platform: RatingPlatform;
  /** The site account (lowercase username): two accounts are two ratings. */
  account: string;
  /** Unique within a pool: `${platform}|${account}` (the chart's data key). */
  key: string;
  points: RatingSeriesPoint[];
  startRating: number;
  latestRating: number;
  /** latest − start ("current vs start"). */
  delta: number;
  /** Highest rating reached in the series. */
  peakRating: number;
  /** Largest single-game rating jump (between consecutive rated games); null if the series never went up. */
  biggestGain: { delta: number; at: Date } | null;
}

export interface CategoryRatingProgress {
  /** The site's rating pool (src/lib/ratingPool.ts), never `time_category`. */
  category: RatingPool;
  series: PlatformSeries[];
  /** Total counted rated games across all platforms in this pool, post-join. */
  games: number;
}

/**
 * The time-control preference a pool falls under (profile.preferredTimeControls
 * speaks `time_category`): ultrabullet is bullet, Daily and correspondence
 * are the slow end.
 */
export const POOL_PREFERENCE: Record<RatingPool, TimeControlCategory> = {
  ultrabullet: 'bullet',
  bullet: 'bullet',
  blitz: 'blitz',
  rapid: 'rapid',
  classical: 'classical',
  correspondence: 'classical',
  daily: 'classical',
};

interface HistoryPoint extends RatingSeriesPoint {
  id: string;
}

/**
 * Rating trajectory per (rating pool × platform account). Filters:
 * - rated lichess / chess.com games with a known user rating + played-at time
 * - pools the user has selected in their preferences (empty = all), via
 *   POOL_PREFERENCE
 * - games played *after* `joinedAt` (so a freshly onboarded user doesn't see a
 *   trajectory drawn entirely from their pre-PatternChess history), and only
 *   from the series' first settled game on: a new account's provisional
 *   swings are the site finding its level, not progress (countedRange in
 *   src/lib/ratingPool.ts — the same rule as the landing page and the Elo
 *   leaderboard). A series needs MIN_SERIES_GAMES counted games.
 *
 * Ratings across pools, platforms or accounts aren't comparable, so we never
 * blend them: each gets its own series.
 */
export function ratingProgressFromGames(
  games: GameRecord[],
  opts: {
    joinedAt?: Date | null;
    preferredCategories?: TimeControlCategory[];
  } = {},
): CategoryRatingProgress[] {
  const joinedMs = opts.joinedAt?.getTime() ?? null;
  const allowed = opts.preferredCategories?.length ? new Set(opts.preferredCategories) : null;

  // (pool, platform, account) → the whole rated history (pre-join included).
  const buckets = new Map<string, { pool: RatingPool; platform: RatingPlatform; account: string; points: HistoryPoint[] }>();
  for (const g of games) {
    if (!g.rated || typeof g.userRating !== 'number' || !g.playedAt) continue;
    if (g.platform !== 'lichess' && g.platform !== 'chess.com') continue;
    const pool = ratingPool(g.platform, g.timeControl);
    if (!pool) continue;
    if (allowed && !allowed.has(POOL_PREFERENCE[pool])) continue;
    const account = (g.username ?? '').toLowerCase();
    const k = `${pool}|${g.platform}|${account}`;
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = { pool, platform: g.platform, account, points: [] }));
    b.points.push({ id: g.id, at: g.playedAt, rating: g.userRating });
  }

  const byPool = new Map<RatingPool, PlatformSeries[]>();
  for (const b of buckets.values()) {
    const all = b.points.sort((x, y) => x.at.getTime() - y.at.getTime() || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const firstInWindow = joinedMs === null ? 0 : all.findIndex((p) => p.at.getTime() >= joinedMs);
    const range = countedRange(
      all.map((p) => p.rating),
      firstInWindow,
    );
    if (!range) continue;
    const arr: RatingSeriesPoint[] = all.slice(range.start, range.end + 1).map(({ at, rating }) => ({ at, rating }));
    const start = arr[0].rating;
    const latest = arr[arr.length - 1].rating;
    let peakRating = start;
    let biggestGain: PlatformSeries['biggestGain'] = null;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].rating > peakRating) peakRating = arr[i].rating;
      if (i > 0) {
        const jump = arr[i].rating - arr[i - 1].rating;
        if (jump > 0 && (!biggestGain || jump > biggestGain.delta)) {
          biggestGain = { delta: jump, at: arr[i].at };
        }
      }
    }
    const list = byPool.get(b.pool) ?? [];
    list.push({
      platform: b.platform,
      account: b.account,
      key: `${b.platform}|${b.account}`,
      points: arr,
      startRating: start,
      latestRating: latest,
      delta: latest - start,
      peakRating,
      biggestGain,
    });
    byPool.set(b.pool, list);
  }

  const out: CategoryRatingProgress[] = [];
  for (const pool of RATING_POOLS) {
    const series = byPool.get(pool);
    if (!series) continue;
    // Lichess first, then chess.com; most recently played account first.
    series.sort(
      (a, b) =>
        (a.platform === b.platform ? 0 : a.platform === 'lichess' ? -1 : 1) ||
        b.points[b.points.length - 1].at.getTime() - a.points[a.points.length - 1].at.getTime(),
    );
    const games = series.reduce((sum, s) => sum + s.points.length, 0);
    out.push({ category: pool, series, games });
  }
  // Most-played pool first.
  out.sort((a, b) => b.games - a.games);
  return out;
}

/**
 * Rating gained since joining: the sum of positive (latest − settled start)
 * deltas across every pool × account series. Series that slipped count as
 * zero rather than subtracting, matching the landing-page `landing.stats`
 * RPC so the personal number and the global one mean the same thing.
 */
export function totalEloGained(progress: CategoryRatingProgress[]): number {
  let total = 0;
  for (const cat of progress) {
    for (const s of cat.series) total += Math.max(s.delta, 0);
  }
  return total;
}

export function useRatingProgress() {
  const games = useGames();
  const { profile } = useAuth();
  const joinedAt = profile?.createdAt ?? null;
  const preferredCategories = profile?.preferredTimeControls ?? [];
  const prefKey = [...preferredCategories].sort().join(',');
  const progress = useMemo(
    () =>
      games.data
        ? ratingProgressFromGames(games.data, {
            joinedAt,
            preferredCategories,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [games.data, joinedAt, prefKey],
  );
  return { progress, isPending: games.isPending };
}
