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

// --- rating ----------------------------------------------------------------------

/** A games row as the rating rules need it. */
export interface RatedGame {
  rated: number | boolean | null;
  user_rating: number | null;
  platform: string | null;
  time_category: string | null;
}

/**
 * Rating now vs a week ago in the most-played rated bucket of `games`
 * (oldest first): the (platform, time category) with the most rated
 * lichess / chess.com games, first vs last rating, at least 2 games. The same
 * rule as reportData's Elo change (facts/report.ts).
 */
export function ratingTrend(games: readonly RatedGame[]): { ratingNow: number | null; ratingWeekAgo: number | null; timeControl: string | null } {
  const buckets = new Map<string, { n: number; first: number; last: number; tc: string }>();
  for (const g of games) {
    if (!g.rated || g.user_rating == null || !g.time_category) continue;
    if (g.platform !== 'lichess' && g.platform !== 'chess.com') continue;
    const key = `${g.platform}|${g.time_category}`;
    const b = buckets.get(key);
    if (b) {
      b.n++;
      b.last = g.user_rating;
    } else buckets.set(key, { n: 1, first: g.user_rating, last: g.user_rating, tc: g.time_category });
  }
  let top: { n: number; first: number; last: number; tc: string } | null = null;
  for (const b of buckets.values()) if (!top || b.n > top.n) top = b;
  return top && top.n >= 2
    ? { ratingNow: top.last, ratingWeekAgo: top.first, timeControl: top.tc }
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
