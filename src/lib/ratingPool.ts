/**
 * Rating pools and rating series: the one rule for every "rating change"
 * number (Elo gained on the landing page and the `elo` leaderboard, the rating
 * chart, the goal line's weekly change, the weekly email). Pure; shared by the
 * app, the Pages Functions (`functions/_shared/ratingSql.ts` builds the same
 * rule in SQL, parity-tested) and copied into the notifier Worker
 * (`workers/notifier/src/facts/reportMath.ts`, test-checked against this file).
 *
 * ## Pools
 *
 * A rating only means something inside the pool the site rated it in, and
 * each site has its own pools. `games.time_category` (base seconds only) is a
 * filter bucket and must never be used to compare ratings: its "classical"
 * mixes chess.com Daily with 30-minute live games, and its "blitz" holds
 * lichess 8+0 and 5+5, which lichess rates as rapid.
 *
 * Both sites classify a live game by its estimated duration,
 * `base + 40 × increment` seconds (40 moves):
 *
 * - chess.com (support article "Why are there different ratings in live
 *   chess?"): bullet < 3 min, blitz 3 to < 10 min, rapid 10 min and up (no
 *   live classical pool: 30 and 60-minute games are rapid). Daily games
 *   (`1/<seconds per move>`) have their own Daily rating.
 * - lichess (`chess.Speed`): ultrabullet < 30 s, bullet < 3 min, blitz < 8 min,
 *   rapid < 25 min, classical from 25 min. Correspondence (`-`, or "N days per
 *   move") is its own pool.
 *
 * Non-standard variants (Chess960 etc.) are rated in pools of their own too,
 * but games rows don't store the variant outside the PGN, and reading every
 * PGN is too slow for the leaderboard; they are under 0.2% of rated games and
 * left in with their time control (checked on production: no effect on the
 * landing total).
 *
 * ## Provisional starts
 *
 * A new account (or a new pool on an old one) starts at a default (lichess
 * 1500, chess.com the level picked at sign-up) with a huge rating deviation,
 * so its first games swing by 100+ points each until the rating converges.
 * That is the site finding the player's level, not improvement. Neither site
 * publishes a game count (both use Glicko rating deviation), so we detect it
 * from the ratings: a series counts from its first **settled** game, the first
 * game after which the rating moves by at most `SETTLED_SWING` (20) points in
 * each of the next `SETTLED_RUN` (3) games (fewer when the history ends
 * sooner, at least one). On production games (2026-12-30): established series
 * (games 61+) move ≤ 10 points in 90% of games and ≤ 26-27 in 99%, and the
 * rule run from game 61 of the 266 series with 100+ games settles 260 of them
 * at once (0.12 games skipped on average); fresh accounts (lichess series
 * opening at 1500, chess.com series opening with two 30+ point swings) settle
 * after a median of 18 games, when their typical swing has fallen to ~20. A
 * series that never settles counts nothing.
 *
 * The settled point is found on the series' whole synced history, including
 * games from before the window (joining PatternChess, the leaderboard week),
 * so a player whose rating settled years ago counts from their first game in
 * the window.
 *
 * A series is one (user, platform, account, pool): two chess.com accounts are
 * two ratings.
 */

export type RatingPlatform = 'lichess' | 'chess.com';

export type RatingPool = 'ultrabullet' | 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence' | 'daily';

/** Chart order: fastest first. */
export const RATING_POOLS: readonly RatingPool[] = [
  'ultrabullet',
  'bullet',
  'blitz',
  'rapid',
  'classical',
  'correspondence',
  'daily',
];

/** Seconds per game both sites assume: base + 40 × increment. */
export const ESTIMATE_MOVES = 40;

/** chess.com live pools by estimated seconds: bullet < 180 ≤ blitz < 600 ≤ rapid. */
export const CHESSCOM_BLITZ_FROM = 180;
export const CHESSCOM_RAPID_FROM = 600;

/** lichess pools by estimated seconds (chess.Speed). */
export const LICHESS_BULLET_FROM = 30;
export const LICHESS_BLITZ_FROM = 180;
export const LICHESS_RAPID_FROM = 480;
export const LICHESS_CLASSICAL_FROM = 1500;

/** A series counts from the first game after which the rating moves ≤ this many points… */
export const SETTLED_SWING = 20;
/** …in each of this many following games. */
export const SETTLED_RUN = 3;
/** Fewest games (from the settled start, inside the window) for a series to count. */
export const MIN_SERIES_GAMES = 3;

/**
 * Bumped whenever the Elo-gained rule changes. The landing stat is a
 * high-water mark (server cache and the build-time snapshot), so a value
 * computed under an older rule must never be kept over a newer one.
 * 1 = time_category series (until 2026-12-30), 2 = pools + settled start.
 */
export const ELO_RULE_VERSION = 2;

/**
 * Estimated seconds of a live time control ("300+5" → 500): the leading
 * number plus 40 × the leading number after '+'. Null unless it starts with a
 * digit. Read with parseFloat so it matches SQLite's CAST(… AS REAL), which
 * `estimatedSecondsSql` (functions/_shared/ratingSql.ts) uses.
 */
export function estimatedSeconds(timeControl: string | null | undefined): number | null {
  if (!timeControl || !/^\d/.test(timeControl)) return null;
  const plus = timeControl.indexOf('+');
  const inc = plus >= 0 ? parseFloat(timeControl.slice(plus + 1)) || 0 : 0;
  return parseFloat(timeControl) + ESTIMATE_MOVES * inc;
}

/** The site's rating pool for a game, null when it has none we know (PGN uploads, unparseable controls). */
export function ratingPool(platform: string | null | undefined, timeControl: string | null | undefined): RatingPool | null {
  if (!timeControl) return null;
  if (platform === 'chess.com') {
    if (timeControl.includes('/') || /day/i.test(timeControl)) return 'daily';
    const s = estimatedSeconds(timeControl);
    if (s === null) return null;
    return s < CHESSCOM_BLITZ_FROM ? 'bullet' : s < CHESSCOM_RAPID_FROM ? 'blitz' : 'rapid';
  }
  if (platform === 'lichess') {
    // Correspondence: "-" in the PGN export, "N days per move" elsewhere.
    if (timeControl === '-' || timeControl.includes('/') || /day/i.test(timeControl)) return 'correspondence';
    const s = estimatedSeconds(timeControl);
    if (s === null) return null;
    if (s < LICHESS_BULLET_FROM) return 'ultrabullet';
    if (s < LICHESS_BLITZ_FROM) return 'bullet';
    if (s < LICHESS_RAPID_FROM) return 'blitz';
    if (s < LICHESS_CLASSICAL_FROM) return 'rapid';
    return 'classical';
  }
  return null;
}

/**
 * Index of a series' first settled game (ratings oldest first): the first `i`
 * whose next min(SETTLED_RUN, remaining) rating changes are all ≤
 * SETTLED_SWING, with at least one change. Null when it never settles.
 */
export function settledStart(ratings: readonly number[]): number | null {
  for (let i = 0; i < ratings.length - 1; i++) {
    const end = Math.min(i + SETTLED_RUN, ratings.length - 1);
    let ok = true;
    for (let j = i; j < end; j++) {
      if (Math.abs(ratings[j + 1] - ratings[j]) > SETTLED_SWING) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return null;
}

/**
 * The part of a series that counts toward a rating change: indices
 * [start, end] of `ratings` (oldest first, the whole synced history), where
 * `firstInWindow` is the index of the first game inside the window (joined
 * PatternChess, the week). Start = the later of that and the settled start;
 * null when the series never settles or fewer than `minGames` games remain.
 */
export function countedRange(
  ratings: readonly number[],
  firstInWindow: number,
  minGames = MIN_SERIES_GAMES,
): { start: number; end: number } | null {
  if (firstInWindow < 0 || firstInWindow >= ratings.length) return null;
  const settled = settledStart(ratings);
  if (settled === null) return null;
  const start = Math.max(settled, firstInWindow);
  const end = ratings.length - 1;
  return end - start + 1 >= minGames ? { start, end } : null;
}

/** Rating change of one series (latest − settled start), null when it doesn't count. */
export function seriesChange(ratings: readonly number[], firstInWindow: number, minGames = MIN_SERIES_GAMES): number | null {
  const r = countedRange(ratings, firstInWindow, minGames);
  return r ? ratings[r.end] - ratings[r.start] : null;
}
