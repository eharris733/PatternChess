// The weekly report: this week's numbers (reportData, a port of the Postgres
// email_report_data()) and feature 6's week-over-week extras (reportDeltaLoader).

import { all } from '../db';
import { MOTIF_LABEL } from '../motifLabels';
import type { ReportDelta } from '../templates/types';
import { allForUsers } from './batch';
import {
  motifSuccess,
  newlyMastered,
  parseMotifs,
  personalBests,
  rungProgress,
  toughestPosition,
  type DrilledRow,
  type WeekBlock,
} from './reportMath';
import type { ContentLoader } from './types';

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();

/** The report as read from SQL: topMotif is a motif id (outbox.ts maps it through MOTIF_LABEL). */
export interface ReportNumbers {
  solved: number;
  attempted: number;
  minutes: number;
  activeDays: number;
  newlyMastered: number;
  gamesPlayed: number;
  eloChange: number | null;
  leaderboardRank: number | null;
  /** Motif id; mapped through MOTIF_LABEL. */
  topMotif: string | null;
}

export type ReportData = ReportNumbers & { periodDays: number };

/** The weekly report numbers for [since, now) — email_report_data(). One player (previews, tests). */
export async function reportData(db: D1Database, userId: string, since: Date, now: Date): Promise<ReportData> {
  return (await reportDataMany(db, [userId], since, now)).get(userId)!;
}

/**
 * reportData for many players at once (the hourly run's weekly_report rows):
 * six statements per chunk of ≤ 90 players (facts/batch.ts) plus one for the
 * whole run (the week's leaderboard), never a per-player loop. Every player
 * asked for gets an entry.
 */
export async function reportDataMany(
  db: D1Database,
  userIds: readonly string[],
  since: Date,
  now: Date,
): Promise<Map<string, ReportData>> {
  const out = new Map<string, ReportData>();
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return out;
  const s = since.toISOString();
  const n = now.toISOString();
  const weekAgo = iso(now.getTime() - 7 * DAY);
  const lo = s < weekAgo ? s : weekAgo;

  const [sessions, mastered, games, rated, optOut, motifs] = await Promise.all([
    // The week's sessions ([since, …)) and the solved count the leaderboard uses ([weekAgo, …)).
    allForUsers<{ user_id: string; attempted: number; solved: number; minutes: number | null; active_days: number; lb_solved: number }>(
      db,
      ids,
      (ph) => `SELECT user_id,
                      coalesce(sum(CASE WHEN started_at >= ? THEN blunders_attempted END), 0) AS attempted,
                      coalesce(sum(CASE WHEN started_at >= ? THEN blunders_correct END), 0) AS solved,
                      sum(CASE WHEN started_at >= ? AND ended_at > started_at
                               THEN min((julianday(ended_at) - julianday(started_at)) * 1440.0, 120) END) AS minutes,
                      count(DISTINCT CASE WHEN started_at >= ? AND blunders_correct > 0 THEN local_date END) AS active_days,
                      coalesce(sum(CASE WHEN started_at >= ? THEN blunders_correct END), 0) AS lb_solved
               FROM training_sessions WHERE started_at >= ? AND user_id IN (${ph})
               GROUP BY user_id`,
      [s, s, s, s, weekAgo, lo],
    ),
    // cycle 4 = the ladder length (SPACED_REPETITION_DAYS).
    allForUsers<{ user_id: string; n: number }>(
      db,
      ids,
      (ph) => `SELECT user_id, count(*) AS n FROM blunders
               WHERE cycle_number = 4 AND last_drill_failed = 0 AND last_drilled_at >= ? AND user_id IN (${ph})
               GROUP BY user_id`,
      [s],
    ),
    allForUsers<{ user_id: string; n: number }>(
      db,
      ids,
      (ph) => `SELECT user_id, count(*) AS n FROM games
               WHERE played_at >= ? AND played_at < ? AND user_id IN (${ph}) GROUP BY user_id`,
      [s, n],
    ),
    allForUsers<{ user_id: string; user_rating: number; platform: string; time_category: string }>(
      db,
      ids,
      (ph) => `SELECT user_id, user_rating, platform, time_category FROM games
               WHERE rated = 1 AND user_rating IS NOT NULL
                 AND played_at >= ? AND played_at < ? AND platform IN ('lichess', 'chess.com')
                 AND time_category IS NOT NULL AND user_id IN (${ph})
               ORDER BY user_id, played_at, id`,
      [s, n],
    ),
    allForUsers<{ id: string; leaderboard_opt_out: number }>(
      db,
      ids,
      (ph) => `SELECT id, leaderboard_opt_out FROM profiles WHERE id IN (${ph})`,
    ),
    allForUsers<{ user_id: string; mo: string; c: number }>(
      db,
      ids,
      (ph) => `SELECT b.user_id, j.value AS mo, count(*) AS c FROM blunders b, json_each(b.motifs) j
               WHERE b.kind = 'tactic' AND b.retired_at IS NULL AND b.created_at >= ? AND b.user_id IN (${ph})
               GROUP BY b.user_id, j.value`,
      [s],
    ),
  ]);

  const sessionsBy = new Map(sessions.map((r) => [r.user_id, r]));
  const masteredBy = new Map(mastered.map((r) => [r.user_id, Number(r.n) || 0]));
  const gamesBy = new Map(games.map((r) => [r.user_id, Number(r.n) || 0]));
  const optedOut = new Set(optOut.filter((r) => Number(r.leaderboard_opt_out) === 1).map((r) => r.id));
  const ratedBy = byUser(rated);
  // Top motif: most blunders, ties to the smallest id (SQL: ORDER BY count DESC, value).
  const motifBy = new Map<string, { mo: string; c: number }>();
  for (const m of motifs) {
    const c = Number(m.c);
    const best = motifBy.get(m.user_id);
    if (!best || c > best.c || (c === best.c && m.mo < best.mo)) motifBy.set(m.user_id, { mo: m.mo, c });
  }

  // The week's leaderboard (players not opted out), read once when anyone needs a rank.
  const mySolved = (id: string) => Number(sessionsBy.get(id)?.lb_solved ?? 0);
  let board: number[] | null = null;
  if (ids.some((id) => mySolved(id) > 0 && !optedOut.has(id))) {
    const rows = await all<{ solved: number }>(
      db,
      `SELECT sum(ts.blunders_correct) AS solved
       FROM training_sessions ts JOIN profiles p ON p.id = ts.user_id
       WHERE ts.started_at >= ? AND p.leaderboard_opt_out = 0
       GROUP BY ts.user_id`,
      [weekAgo],
    );
    board = rows.map((r) => Number(r.solved) || 0);
  }

  for (const id of ids) {
    const sess = sessionsBy.get(id);
    // Elo change in the most-played (platform, time category) bucket: last - first rating.
    const buckets = new Map<string, { n: number; first: number; last: number }>();
    for (const g of ratedBy.get(id) ?? []) {
      const key = `${g.platform}|${g.time_category}`;
      const b = buckets.get(key);
      if (b) {
        b.n++;
        b.last = g.user_rating;
      } else buckets.set(key, { n: 1, first: g.user_rating, last: g.user_rating });
    }
    let top: { n: number; first: number; last: number } | null = null;
    for (const b of buckets.values()) if (!top || b.n > top.n) top = b;
    const eloChange = top && top.n >= 2 ? top.last - top.first : null;

    const mine = mySolved(id);
    const leaderboardRank = board && mine > 0 && !optedOut.has(id) ? 1 + board.filter((x) => x > mine).length : null;

    out.set(id, {
      periodDays: Math.max(1, Math.round((now.getTime() - since.getTime()) / DAY)),
      attempted: Number(sess?.attempted ?? 0),
      solved: Number(sess?.solved ?? 0),
      minutes: Math.round(Number(sess?.minutes ?? 0)),
      activeDays: Number(sess?.active_days ?? 0),
      newlyMastered: masteredBy.get(id) ?? 0,
      gamesPlayed: gamesBy.get(id) ?? 0,
      eloChange,
      leaderboardRank,
      topMotif: motifBy.get(id)?.mo ?? null,
    });
  }
  return out;
}

// --- feature 6: week-over-week ------------------------------------------------------

interface WeekRow {
  user_id: string;
  wk: number;
  attempted: number;
  solved: number;
  minutes: number | null;
  active_days: number;
}

interface DrilledSqlRow {
  user_id: string;
  id: string;
  fen: string;
  kind: string;
  motifs: string | null;
  last_drilled_at: string;
  last_drill_failed: number;
  cycle_number: number;
  times_attempted: number;
  times_correct: number;
  retired_at: string | null;
}

function byUser<T extends { user_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.user_id);
    if (list) list.push(r);
    else out.set(r.user_id, [r]);
  }
  return out;
}

/**
 * Feature 6: last week's numbers (reportData's SQL shifted a week), path
 * rungs climbed, the most-drilled motif's first-try success, the toughest
 * position and personal bests (EmailData.reportDelta). The weeks are 7-day
 * blocks counted back from `now`, so week 0 is exactly reportData's window.
 * Three batched statements per chunk of players:
 *   1. training_sessions by 7-day block (all history: path total, records)
 *   2. positions drilled in the last two weeks (motif, toughest, mastered)
 *   3. games played the week before
 * The pure math lives in reportMath.ts (shared with the note job).
 */
export const reportDeltaLoader: ContentLoader<'reportDelta'> = {
  field: 'reportDelta',
  kinds: ['weekly_report'],
  async load(db, rows, now) {
    const ids = rows.map((r) => r.userId);
    const n = now.toISOString();
    const weekAgo = iso(now.getTime() - 7 * DAY);
    const twoWeeksAgo = iso(now.getTime() - 14 * DAY);
    const [weeks, drilled, games] = await Promise.all([
      allForUsers<WeekRow>(
        db,
        ids,
        (ph) => `SELECT user_id, CAST((julianday(?) - julianday(started_at)) / 7 AS INTEGER) AS wk,
                        coalesce(sum(blunders_attempted), 0) AS attempted,
                        coalesce(sum(blunders_correct), 0) AS solved,
                        sum(CASE WHEN ended_at > started_at
                                 THEN min((julianday(ended_at) - julianday(started_at)) * 1440.0, 120) END) AS minutes,
                        count(DISTINCT CASE WHEN blunders_correct > 0 THEN local_date END) AS active_days
                 FROM training_sessions
                 WHERE started_at < ? AND user_id IN (${ph})
                 GROUP BY user_id, wk`,
        [n, n],
      ),
      allForUsers<DrilledSqlRow>(
        db,
        ids,
        (ph) => `SELECT user_id, id, fen, kind, motifs, last_drilled_at, last_drill_failed, cycle_number,
                        times_attempted, times_correct, retired_at
                 FROM blunders
                 WHERE last_drilled_at >= ? AND last_drilled_at < ? AND user_id IN (${ph})`,
        [twoWeeksAgo, n],
      ),
      allForUsers<{ user_id: string; n: number }>(
        db,
        ids,
        (ph) => `SELECT user_id, count(*) AS n FROM games
                 WHERE played_at >= ? AND played_at < ? AND user_id IN (${ph}) GROUP BY user_id`,
        [twoWeeksAgo, weekAgo],
      ),
    ]);
    const weeksBy = byUser(weeks);
    const drilledBy = byUser(drilled);
    const gamesBy = new Map(games.map((g) => [g.user_id, Number(g.n) || 0]));

    const out = new Map<string, ReportDelta>();
    for (const r of rows) {
      const blocks: WeekBlock[] = (weeksBy.get(r.userId) ?? []).map((w) => ({
        wk: Number(w.wk),
        attempted: Number(w.attempted) || 0,
        solved: Number(w.solved) || 0,
        minutes: Math.round(Number(w.minutes ?? 0)),
        activeDays: Number(w.active_days) || 0,
      }));
      const wk = (k: number) => blocks.find((b) => b.wk === k);
      const thisWeek = wk(0);
      const lastWeek = wk(1);
      const total = blocks.reduce((s, b) => s + b.attempted, 0);
      const rungs = rungProgress(total - (thisWeek?.attempted ?? 0), total);
      const positions: DrilledRow[] = (drilledBy.get(r.userId) ?? []).map((b) => ({
        id: b.id,
        fen: b.fen,
        kind: b.kind,
        motifs: parseMotifs(b.motifs),
        wk: b.last_drilled_at >= weekAgo ? 0 : 1,
        lastDrillFailed: Number(b.last_drill_failed) === 1,
        cycleNumber: Number(b.cycle_number) || 0,
        timesAttempted: Number(b.times_attempted) || 0,
        timesCorrect: Number(b.times_correct) || 0,
        retired: b.retired_at != null,
        lastDrilledAt: b.last_drilled_at,
      }));
      const motif = motifSuccess(positions, (m) => m in MOTIF_LABEL);
      out.set(r.userId, {
        previous: {
          solved: lastWeek?.solved ?? 0,
          attempted: lastWeek?.attempted ?? 0,
          minutes: lastWeek?.minutes ?? 0,
          activeDays: lastWeek?.activeDays ?? 0,
          newlyMastered: newlyMastered(positions, 1),
          gamesPlayed: gamesBy.get(r.userId) ?? 0,
        },
        rungsClimbed: rungs.climbed,
        nextRungAt: rungs.nextAt,
        toNextRung: rungs.toNext,
        motifSuccess: motif ? { ...motif, motif: MOTIF_LABEL[motif.motif] } : null,
        toughest: toughestPosition(positions),
        personalBests: personalBests(blocks),
      });
    }
    return out;
  },
};
