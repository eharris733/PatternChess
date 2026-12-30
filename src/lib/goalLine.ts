import type { TimeControlCategory } from '../services/chessApiService';
import { settledStart, type RatingPool } from './ratingPool';

/**
 * Today's goal line (2026-12-16 review, item 4): "Rapid 1742 → 1900 · +22
 * this week". Pure: fed the game stat rows (`stats.gameRows`) with each
 * game's time category already resolved.
 *
 * Current = the rating after the newest rated game in the time control, on
 * the platform played most there. The weekly change is that minus the rating
 * after the newest game played before the week began (null when there is no
 * such game, so a brand-new player never reads "+0").
 *
 * Ratings are compared inside one rating pool only (src/lib/ratingPool.ts):
 * the time control's games on that platform are narrowed to their most-played
 * pool (lichess rates 8+0 as rapid, chess.com Daily is its own rating). The
 * weekly change is also null while the pool's rating hasn't settled at the
 * week-ago game (a new account's provisional swings).
 */

export interface GoalLineRow {
  platform: string | null;
  category: TimeControlCategory | null;
  rated: boolean | null;
  user_rating: number | null;
  played_at: string | null;
  /** ratingPool(platform, time_control); undefined = treat the time control as one pool. */
  pool?: RatingPool | null;
}

export interface GoalLine {
  tc: TimeControlCategory;
  platform: 'lichess' | 'chess.com';
  current: number;
  /** The onboarding target for this time control, when one was set. */
  target: number | null;
  weekChange: number | null;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

type Rated = { platform: 'lichess' | 'chess.com'; category: TimeControlCategory; pool: RatingPool | null | undefined; rating: number; at: number };

function ratedRows(rows: readonly GoalLineRow[]): Rated[] {
  const out: Rated[] = [];
  for (const r of rows) {
    if (r.rated === false || !r.category || !r.played_at) continue;
    if (r.platform !== 'lichess' && r.platform !== 'chess.com') continue;
    const rating = r.user_rating ?? NaN;
    const at = Date.parse(r.played_at);
    if (!Number.isFinite(rating) || rating <= 0 || !Number.isFinite(at)) continue;
    if (r.pool === null) continue;
    out.push({ platform: r.platform, category: r.category, pool: r.pool, rating, at });
  }
  return out;
}

/** The time control most of the rated games were played in. */
function mostPlayed(rows: readonly Rated[], allowed: readonly TimeControlCategory[]): TimeControlCategory | null {
  const counts = new Map<TimeControlCategory, number>();
  for (const r of rows) {
    if (allowed.length > 0 && !allowed.includes(r.category)) continue;
    counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  }
  let best: TimeControlCategory | null = null;
  for (const [tc, n] of counts) if (best == null || n > (counts.get(best) ?? 0)) best = tc;
  return best;
}

export function goalLineFrom(
  rows: readonly GoalLineRow[],
  opts: {
    target?: { tc: TimeControlCategory; rating: number } | null;
    /** The player's picked time controls (profile.preferredTimeControls); empty = any. */
    preferred?: readonly TimeControlCategory[];
    now?: number;
  } = {},
): GoalLine | null {
  const rated = ratedRows(rows);
  const tc = opts.target?.tc ?? mostPlayed(rated, opts.preferred ?? []) ?? mostPlayed(rated, []);
  if (!tc) return null;
  const inTc = rated.filter((r) => r.category === tc);
  if (inTc.length === 0) return null;
  const perPlatform = new Map<string, number>();
  for (const r of inTc) perPlatform.set(r.platform, (perPlatform.get(r.platform) ?? 0) + 1);
  const platform = (perPlatform.get('lichess') ?? 0) >= (perPlatform.get('chess.com') ?? 0) ? 'lichess' : 'chess.com';
  const onPlatform = inTc.filter((r) => r.platform === platform);
  const perPool = new Map<string, number>();
  for (const r of onPlatform) perPool.set(String(r.pool), (perPool.get(String(r.pool)) ?? 0) + 1);
  let pool: string | null = null;
  for (const [p, n] of perPool) if (pool == null || n > (perPool.get(pool) ?? 0)) pool = p;
  const series = onPlatform.filter((r) => String(r.pool) === pool).sort((a, b) => b.at - a.at);
  const current = series[0].rating;
  const weekStart = (opts.now ?? Date.now()) - WEEK_MS;
  const beforeIdx = series.findIndex((r) => r.at < weekStart);
  // Oldest first: the week-ago game must be at or after the settled start.
  const oldestFirst = series.map((r) => r.rating).reverse();
  const settled = settledStart(oldestFirst);
  const before =
    beforeIdx >= 0 && settled !== null && series.length - 1 - beforeIdx >= settled ? series[beforeIdx] : undefined;
  return {
    tc,
    platform,
    current,
    target: opts.target && opts.target.tc === tc ? opts.target.rating : null,
    weekChange: before ? current - before.rating : null,
  };
}
