// The fact sheet behind one player's weekly note (feature 3, see notes.ts):
// the SQL that gathers every eligible player's week in a handful of
// statements, and the pure step that turns those rows into the sheet Claude
// writes from. The sheet carries no ids, names, handles or emails: only
// numbers, motif / phase / opening labels and time-control words.
import { createHash } from 'node:crypto';
import { MOTIF_LABEL } from '../../workers/notifier/src/motifLabels.ts';
import {
  motifSuccess,
  parseMotifs,
  personalBests,
  ratingTrend,
  rungProgress,
  toughestPosition,
  weekStartOf,
  type DrilledRow,
  type PersonalBestId,
  type RatedGame,
  type WeekBlock,
} from '../../workers/notifier/src/facts/reportMath.ts';
import { localTime } from '../../workers/notifier/src/rules/time.ts';

const DAY = 86_400_000;

/** What one note is written from. Every number in it may appear in the note. */
export interface NoteSheet {
  /** The last seven days (the report goes out on Sunday). */
  thisWeek: {
    daysTrained: number;
    positionsAttempted: number;
    positionsSolvedFirstTry: number;
    minutesTraining: number;
    newlyMastered: number;
    gamesPlayed: number;
  };
  weekBefore: { daysTrained: number; positionsSolvedFirstTry: number; gamesPlayed: number };
  currentStreakDays: number;
  /** Rating move this week in the most-played rated time control. */
  ratingChange: { timeControl: string; points: number } | null;
  /** The motif seen most in new blunders from this week's games. */
  mostCommonNewBlunder: string | null;
  /** The motif drilled most this week and how it went. */
  mostDrilledPattern: { pattern: string; solvedFirstTry: number; positionsDrilled: number } | null;
  /** Misses on the first try this week by game phase (non-zero phases only). */
  firstTryMissesByPhase: Record<string, number>;
  /** The position giving the most trouble (lifetime misses). */
  toughestPosition: { timesMissed: number; phase: string | null; opening: string | null } | null;
  /** The opening family played most this week, when one stands out. */
  mostPlayedOpening: { name: string; games: number } | null;
  path: { rungsClimbedThisWeek: number; positionsToNextRung: number | null };
  personalBests: string[];
  positionsDueNow: number;
}

/** Plain words for the personal-best ids (the sheet never carries raw ids). */
export const PERSONAL_BEST_WORDS: Record<PersonalBestId, string> = {
  'most-solved-week': 'most positions solved in a week',
  'most-active-days': 'most days trained in a week',
  'most-minutes-week': 'most minutes trained in a week',
};

// --- raw rows (one array per query, every eligible player) --------------------------

export interface PlayerRow {
  id: string;
  timezone: string | null;
  streak: number | null;
}
export interface WeekSqlRow {
  user_id: string;
  wk: number;
  attempted: number;
  solved: number;
  minutes: number | null;
  active_days: number;
}
export interface DrilledSqlRow {
  user_id: string;
  id: string;
  fen: string;
  kind: string;
  phase: string | null;
  motifs: string | null;
  last_drilled_at: string;
  last_drill_failed: number;
  cycle_number: number;
  times_attempted: number;
  times_correct: number;
  retired_at: string | null;
  opening_family: string | null;
}
export interface GameSqlRow extends RatedGame {
  user_id: string;
  played_at: string;
  opening_family: string | null;
}
export interface MotifSqlRow {
  user_id: string;
  motif: string;
  n: number;
}
export interface DueSqlRow {
  user_id: string;
  n: number;
}

export interface RawWeek {
  players: PlayerRow[];
  weeks: WeekSqlRow[];
  drilled: DrilledSqlRow[];
  games: GameSqlRow[];
  newMotifs: MotifSqlRow[];
  due: DueSqlRow[];
}

// --- SQL ------------------------------------------------------------------------

/** SQL literal (wrangler can't bind parameters). */
export function lit(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`non-finite number in SQL: ${v}`);
    return String(v);
  }
  return `'${v.replace(/'/g, "''")}'`;
}

export interface Window {
  now: string;
  weekAgo: string;
  twoWeeksAgo: string;
}

export function windowFor(now: Date): Window {
  return {
    now: now.toISOString(),
    weekAgo: new Date(now.getTime() - 7 * DAY).toISOString(),
    twoWeeksAgo: new Date(now.getTime() - 14 * DAY).toISOString(),
  };
}

/**
 * Players who will get a weekly report with something to say: reports on,
 * email on, an address (a Lichess placeholder needs a confirmed contact
 * address), English (notes are written in English only for now), and a
 * training session in the last two weeks.
 */
export function eligibleSql(w: Window, userIds?: readonly string[]): string {
  const only = userIds?.length ? `AND p.id IN (${userIds.map(lit).join(', ')})` : '';
  return `SELECT p.id FROM profiles p JOIN "user" u ON u.id = p.id
    WHERE p.email_opt_in = 1 AND p.email_reports <> 'off'
      AND (p.locale IS NULL OR p.locale = 'en')
      AND (u.email NOT LIKE '%@lichess.invalid' OR p.contact_email_verified_at IS NOT NULL)
      AND EXISTS (SELECT 1 FROM training_sessions t WHERE t.user_id = p.id AND t.started_at >= ${lit(w.twoWeeksAgo)})
      ${only}`;
}

/** The queries, in RawWeek order. Each is one statement over every eligible player. */
export function factQueries(w: Window, userIds?: readonly string[]): Record<keyof RawWeek, string> {
  const elig = `(${eligibleSql(w, userIds)})`;
  return {
    players: `SELECT p.id, p.timezone, p.current_streak_days AS streak FROM profiles p WHERE p.id IN ${elig} ORDER BY p.id`,
    weeks: `SELECT user_id, CAST((julianday(${lit(w.now)}) - julianday(started_at)) / 7 AS INTEGER) AS wk,
        coalesce(sum(blunders_attempted), 0) AS attempted,
        coalesce(sum(blunders_correct), 0) AS solved,
        sum(CASE WHEN ended_at > started_at THEN min((julianday(ended_at) - julianday(started_at)) * 1440.0, 120) END) AS minutes,
        count(DISTINCT CASE WHEN blunders_correct > 0 THEN local_date END) AS active_days
      FROM training_sessions WHERE started_at < ${lit(w.now)} AND user_id IN ${elig}
      GROUP BY user_id, wk`,
    drilled: `SELECT b.user_id, b.id, b.fen, b.kind, b.phase, b.motifs, b.last_drilled_at, b.last_drill_failed, b.cycle_number,
        b.times_attempted, b.times_correct, b.retired_at, g.opening_family
      FROM blunders b LEFT JOIN games g ON g.id = b.game_id
      WHERE b.last_drilled_at >= ${lit(w.twoWeeksAgo)} AND b.last_drilled_at < ${lit(w.now)} AND b.user_id IN ${elig}`,
    games: `SELECT user_id, played_at, rated, user_rating, platform, time_control, username, opening_family FROM games
      WHERE played_at >= ${lit(w.twoWeeksAgo)} AND played_at < ${lit(w.now)} AND user_id IN ${elig}
      ORDER BY user_id, played_at, id`,
    newMotifs: `SELECT b.user_id, j.value AS motif, count(*) AS n FROM blunders b, json_each(b.motifs) j
      WHERE b.kind = 'tactic' AND b.retired_at IS NULL AND b.created_at >= ${lit(w.weekAgo)} AND b.user_id IN ${elig}
      GROUP BY b.user_id, j.value`,
    due: `SELECT user_id, count(*) AS n FROM blunders
      WHERE next_drill_at <= ${lit(w.now)} AND retired_at IS NULL AND kind IN ('tactic', 'endgame') AND user_id IN ${elig}
      GROUP BY user_id`,
  };
}

// --- rows -> sheets ----------------------------------------------------------------

export interface PlayerWeek {
  userId: string;
  /** The player's local Monday of this week (email_notes.week_start). */
  weekStart: string;
  sheet: NoteSheet;
}

function by<T extends { user_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.user_id);
    if (list) list.push(r);
    else out.set(r.user_id, [r]);
  }
  return out;
}

const PHASES = new Set(['opening', 'middlegame', 'endgame']);

export function buildSheets(raw: RawWeek, now: Date): PlayerWeek[] {
  const w = windowFor(now);
  const weeks = by(raw.weeks);
  const drilled = by(raw.drilled);
  const games = by(raw.games);
  const motifs = by(raw.newMotifs);
  const due = new Map(raw.due.map((d) => [d.user_id, Number(d.n) || 0]));

  return raw.players.map((p) => {
    const lt = localTime(now, p.timezone);
    const blocks: WeekBlock[] = (weeks.get(p.id) ?? []).map((r) => ({
      wk: Number(r.wk),
      attempted: Number(r.attempted) || 0,
      solved: Number(r.solved) || 0,
      minutes: Math.round(Number(r.minutes ?? 0)),
      activeDays: Number(r.active_days) || 0,
    }));
    const wk0 = blocks.find((b) => b.wk === 0);
    const wk1 = blocks.find((b) => b.wk === 1);
    const total = blocks.reduce((s, b) => s + b.attempted, 0);
    const rungs = rungProgress(total - (wk0?.attempted ?? 0), total);

    const drilledRows = drilled.get(p.id) ?? [];
    const positions: DrilledRow[] = drilledRows.map((b) => ({
      id: b.id,
      fen: b.fen,
      kind: b.kind,
      motifs: parseMotifs(b.motifs),
      wk: b.last_drilled_at >= w.weekAgo ? 0 : 1,
      lastDrillFailed: Number(b.last_drill_failed) === 1,
      cycleNumber: Number(b.cycle_number) || 0,
      timesAttempted: Number(b.times_attempted) || 0,
      timesCorrect: Number(b.times_correct) || 0,
      retired: b.retired_at != null,
      lastDrilledAt: b.last_drilled_at,
    }));
    const motif = motifSuccess(positions, (m) => m in MOTIF_LABEL);
    const tough = toughestPosition(positions);
    const toughRow = tough ? drilledRows.find((b) => b.id === tough.blunderId) : undefined;

    const missesByPhase: Record<string, number> = {};
    for (const b of drilledRows) {
      if (b.last_drilled_at < w.weekAgo || Number(b.last_drill_failed) !== 1 || !b.phase || !PHASES.has(b.phase)) continue;
      missesByPhase[b.phase] = (missesByPhase[b.phase] ?? 0) + 1;
    }

    const myGames = games.get(p.id) ?? [];
    const thisWeekGames = myGames.filter((g) => g.played_at >= w.weekAgo);
    const trend = ratingTrend(thisWeekGames);
    const families = new Map<string, number>();
    for (const g of thisWeekGames) if (g.opening_family) families.set(g.opening_family, (families.get(g.opening_family) ?? 0) + 1);
    const [topFamily] = [...families.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

    const topNew = (motifs.get(p.id) ?? [])
      .filter((m) => m.motif in MOTIF_LABEL)
      .sort((a, b) => Number(b.n) - Number(a.n) || a.motif.localeCompare(b.motif))[0];

    const sheet: NoteSheet = {
      thisWeek: {
        daysTrained: wk0?.activeDays ?? 0,
        positionsAttempted: wk0?.attempted ?? 0,
        positionsSolvedFirstTry: wk0?.solved ?? 0,
        minutesTraining: wk0?.minutes ?? 0,
        newlyMastered: positions.filter((r) => r.wk === 0 && r.cycleNumber === 4 && !r.lastDrillFailed).length,
        gamesPlayed: thisWeekGames.length,
      },
      weekBefore: {
        daysTrained: wk1?.activeDays ?? 0,
        positionsSolvedFirstTry: wk1?.solved ?? 0,
        gamesPlayed: myGames.length - thisWeekGames.length,
      },
      currentStreakDays: Number(p.streak) || 0,
      ratingChange:
        trend.ratingNow != null && trend.ratingWeekAgo != null && trend.timeControl
          ? { timeControl: trend.timeControl, points: trend.ratingNow - trend.ratingWeekAgo }
          : null,
      mostCommonNewBlunder: topNew ? MOTIF_LABEL[topNew.motif] : null,
      mostDrilledPattern: motif ? { pattern: MOTIF_LABEL[motif.motif], solvedFirstTry: motif.solved, positionsDrilled: motif.attempted } : null,
      firstTryMissesByPhase: missesByPhase,
      toughestPosition: tough
        ? { timesMissed: tough.misses, phase: toughRow?.phase && PHASES.has(toughRow.phase) ? toughRow.phase : null, opening: toughRow?.opening_family ?? null }
        : null,
      mostPlayedOpening: topFamily && topFamily[1] >= 3 ? { name: topFamily[0], games: topFamily[1] } : null,
      path: { rungsClimbedThisWeek: rungs.climbed, positionsToNextRung: rungs.toNext },
      personalBests: personalBests(blocks).map((id) => PERSONAL_BEST_WORDS[id]),
      positionsDueNow: due.get(p.id) ?? 0,
    };
    return { userId: p.id, weekStart: weekStartOf(lt.today, lt.isoDow), sheet };
  });
}

/** Bump when the prompt or the sheet's meaning changes: every note is rewritten. */
export const NOTE_VERSION = 1;

export function factsHash(sheet: NoteSheet): string {
  return createHash('sha256').update(`v${NOTE_VERSION}|${JSON.stringify(sheet)}`).digest('hex').slice(0, 32);
}

/** Every number the note may say: each number in the sheet, plus 1. */
export function allowedNumbers(sheet: NoteSheet): number[] {
  const out = new Set<number>([1]);
  const walk = (v: unknown) => {
    if (typeof v === 'number') out.add(Math.abs(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(sheet);
  return [...out].sort((a, b) => a - b);
}

/** Every word of text in the sheet (labels, openings, phases), lower case: the names a note may use. */
export function sheetWords(sheet: NoteSheet): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown, key?: string) => {
    if (typeof v === 'string') for (const m of v.toLowerCase().matchAll(/[a-z]+/g)) out.add(m[0]);
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
    if (key) for (const m of key.replace(/([A-Z])/g, ' $1').toLowerCase().matchAll(/[a-z]+/g)) out.add(m[0]);
  };
  walk(sheet);
  return out;
}
