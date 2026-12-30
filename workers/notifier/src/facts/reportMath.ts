// Pure week-over-week math for the weekly report (feature 6), shared by the
// Worker (facts/report.ts reportDeltaLoader) and the offline note job
// (scripts/email/notes.ts, which imports this file with a .ts extension under
// Node's type stripping). Keep it free of imports for that reason.

/**
 * Copy of PATH_RUNGS (src/lib/progression.ts): lifetime first-attempt
 * positions trained (sum of training_sessions.blunders_attempted) at which
 * each path rung opens. reportMath.test.ts fails if the two drift apart.
 */
export const PATH_RUNGS: readonly number[] = [10, 25, 50, 100, 200, 350, 500, 750, 1000];

/** Rungs reached with `trained` positions (src/lib/progression.ts pathProgress().reached). */
export function rungsReached(trained: number): number {
  return PATH_RUNGS.filter((at) => trained >= at).length;
}

export interface RungProgress {
  /** Rungs climbed between `before` and `after` positions trained. */
  climbed: number;
  /** The next rung's position count, null at the top. */
  nextAt: number | null;
  /** Positions to go until it, null at the top. */
  toNext: number | null;
}

export function rungProgress(before: number, after: number): RungProgress {
  const climbed = Math.max(0, rungsReached(after) - rungsReached(before));
  const nextAt = PATH_RUNGS.find((at) => after < at) ?? null;
  return { climbed, nextAt, toNext: nextAt === null ? null : nextAt - after };
}

// --- weekly blocks --------------------------------------------------------------

/**
 * One 7-day block of training, counted back from the report's `now`:
 * wk 0 = [now - 7d, now) (the report's own window), wk 1 = the week before …
 */
export interface WeekBlock {
  wk: number;
  attempted: number;
  solved: number;
  minutes: number;
  activeDays: number;
}

/**
 * Personal bests: this week (wk 0) beats every earlier 7-day block. Ids:
 *   most-solved-week    most positions solved on the first try in a week
 *   most-active-days    most days trained in a week
 *   most-minutes-week   most minutes trained in a week
 * Only counted with at least PB_MIN_PRIOR_WEEKS earlier weeks that had a
 * session (a second-ever week isn't a record worth a line), and above a small
 * floor so a record of 1 isn't celebrated.
 */
export const PERSONAL_BEST_IDS = ['most-solved-week', 'most-active-days', 'most-minutes-week'] as const;
export type PersonalBestId = (typeof PERSONAL_BEST_IDS)[number];

export const PB_MIN_PRIOR_WEEKS = 2;
const PB_FLOOR: Record<PersonalBestId, number> = { 'most-solved-week': 5, 'most-active-days': 2, 'most-minutes-week': 10 };
const PB_VALUE: Record<PersonalBestId, (w: WeekBlock) => number> = {
  'most-solved-week': (w) => w.solved,
  'most-active-days': (w) => w.activeDays,
  'most-minutes-week': (w) => w.minutes,
};

export function personalBests(weeks: readonly WeekBlock[]): PersonalBestId[] {
  const now = weeks.find((w) => w.wk === 0);
  const prior = weeks.filter((w) => w.wk > 0 && w.attempted > 0);
  if (!now || prior.length < PB_MIN_PRIOR_WEEKS) return [];
  return PERSONAL_BEST_IDS.filter((id) => {
    const v = PB_VALUE[id](now);
    return v >= PB_FLOOR[id] && prior.every((w) => v > PB_VALUE[id](w));
  });
}

// --- drilled positions ------------------------------------------------------------

/** A position drilled in the last two weeks (blunders row, last_drilled_at in the window). */
export interface DrilledRow {
  id: string;
  fen: string;
  kind: string;
  /** Motif ids (blunders.motifs). */
  motifs: string[];
  /** 0 = drilled this week, 1 = the week before (by last_drilled_at). */
  wk: 0 | 1;
  lastDrillFailed: boolean;
  cycleNumber: number;
  timesAttempted: number;
  timesCorrect: number;
  retired: boolean;
  lastDrilledAt: string;
}

/** Fewest positions in a motif before its success rate is worth a line. */
export const MOTIF_MIN_POSITIONS = 3;

export interface MotifSuccessRaw {
  motif: string;
  solved: number;
  attempted: number;
  prevSolved: number;
  prevAttempted: number;
}

/**
 * The motif drilled most this week (tactics only), with its first-try success.
 * Without a per-attempt log, "attempted" = positions last drilled in the
 * week and "solved" = those whose last drill's first attempt succeeded; the
 * prev* numbers are positions last drilled the week before (a position
 * drilled in both weeks counts only in this one, so prev* is a lower bound).
 */
export function motifSuccess(rows: readonly DrilledRow[], known: (motif: string) => boolean = () => true): MotifSuccessRaw | null {
  const per = new Map<string, MotifSuccessRaw>();
  for (const r of rows) {
    if (r.kind !== 'tactic') continue;
    for (const m of new Set(r.motifs)) {
      if (!known(m)) continue;
      const e = per.get(m) ?? { motif: m, solved: 0, attempted: 0, prevSolved: 0, prevAttempted: 0 };
      if (r.wk === 0) {
        e.attempted++;
        if (!r.lastDrillFailed) e.solved++;
      } else {
        e.prevAttempted++;
        if (!r.lastDrillFailed) e.prevSolved++;
      }
      per.set(m, e);
    }
  }
  let best: MotifSuccessRaw | null = null;
  for (const e of per.values()) {
    if (e.attempted < MOTIF_MIN_POSITIONS) continue;
    if (!best || e.attempted > best.attempted || (e.attempted === best.attempted && e.motif < best.motif)) best = e;
  }
  return best;
}

/** Fewest lifetime misses before a position is "the toughest". */
export const TOUGHEST_MIN_MISSES = 2;

/**
 * The position giving the most trouble: drilled this week, its last first
 * attempt failed, live, tactic or endgame, most lifetime misses
 * (times_attempted - times_correct; ties go to the latest drilled).
 */
export function toughestPosition(rows: readonly DrilledRow[]): { blunderId: string; fen: string; misses: number } | null {
  let best: DrilledRow | null = null;
  let bestMisses = 0;
  for (const r of rows) {
    if (r.wk !== 0 || !r.lastDrillFailed || r.retired || (r.kind !== 'tactic' && r.kind !== 'endgame')) continue;
    const misses = r.timesAttempted - r.timesCorrect;
    if (misses < TOUGHEST_MIN_MISSES) continue;
    if (!best || misses > bestMisses || (misses === bestMisses && r.lastDrilledAt > best.lastDrilledAt)) {
      best = r;
      bestMisses = misses;
    }
  }
  return best ? { blunderId: best.id, fen: best.fen, misses: bestMisses } : null;
}

/** Positions mastered in week `wk` (same rule as reportData: cycle 4, last drill passed). */
export function newlyMastered(rows: readonly DrilledRow[], wk: 0 | 1): number {
  return rows.filter((r) => r.wk === wk && r.cycleNumber === 4 && !r.lastDrillFailed).length;
}

/** JSON text of blunders.motifs → ids (anything malformed = none). */
export function parseMotifs(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string');
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** '+3', '-2', '' for no change (the deltaStats block's change column). */
export function signedChange(now: number, before: number): string {
  const d = Math.round(now - before);
  return d > 0 ? `+${d}` : d < 0 ? `-${Math.abs(d)}` : '';
}

// --- rating pools ----------------------------------------------------------------
// Copy of the rating-pool rule (src/lib/ratingPool.ts): which site rating pool
// a game is rated in, and where a rating series starts counting (its first
// settled game, past a new account's provisional swings). Kept here (this file
// has no imports, see the top) like PATH_RUNGS; reportMath.test.ts fails if
// the copy drifts from the app. Read the app file for the reasoning.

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
 * Estimated seconds of a live time control ("300+5" → 500): the leading
 * number plus 40 × the leading number after '+'. Null unless it starts with a
 * digit. Read with parseFloat so it matches SQLite's CAST(… AS REAL), which
 * the app's SQL (functions/_shared/ratingSql.ts) uses.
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

// --- rating ----------------------------------------------------------------------

/** A games row as the rating rules need it. */
export interface RatedGame {
  rated: number | boolean | null;
  user_rating: number | null;
  platform: string | null;
  /** Raw time control: the rating pool comes from it (../ratingPool.ts), never from time_category. */
  time_control: string | null;
  /** The site account; two accounts are two ratings. Missing = one account. */
  username?: string | null;
}

/**
 * Rating now vs the start of `games` (oldest first, one window: the week) in
 * the most-played rating series: the (platform, account, rating pool) with
 * the most rated lichess / chess.com games. Counted from the series' first
 * settled game (a new account's provisional swings are not progress), at
 * least 2 games from there; else nulls. `timeControl` is the pool
 * ('blitz', 'daily', …). reportData's Elo change (facts/report.ts) is the same
 * number.
 */
export function ratingTrend(games: readonly RatedGame[]): { ratingNow: number | null; ratingWeekAgo: number | null; timeControl: string | null } {
  const buckets = new Map<string, { ratings: number[]; pool: string }>();
  for (const g of games) {
    if (!g.rated || g.user_rating == null) continue;
    if (g.platform !== 'lichess' && g.platform !== 'chess.com') continue;
    const pool = ratingPool(g.platform, g.time_control);
    if (!pool) continue;
    const key = `${g.platform}|${(g.username ?? '').toLowerCase()}|${pool}`;
    const b = buckets.get(key);
    if (b) b.ratings.push(g.user_rating);
    else buckets.set(key, { ratings: [g.user_rating], pool });
  }
  let top: { ratings: number[]; pool: string } | null = null;
  for (const b of buckets.values()) if (!top || b.ratings.length > top.ratings.length) top = b;
  const range = top ? countedRange(top.ratings, 0, 2) : null;
  return top && range
    ? { ratingNow: top.ratings[range.end], ratingWeekAgo: top.ratings[range.start], timeControl: top.pool }
    : { ratingNow: null, ratingWeekAgo: null, timeControl: null };
}

// --- dates -----------------------------------------------------------------------

/** YYYY-MM-DD plus `n` days. */
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The local Monday of the ISO week containing `localToday` (isoDow 1 = Monday … 7 = Sunday). */
export function weekStartOf(localToday: string, isoDow: number): string {
  return addDays(localToday, -((isoDow || 1) - 1));
}
