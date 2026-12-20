// Feature 5: the full plan (EmailData.plan), the same steps and numbers as
// the app's useDailyPlan (src/hooks/useDailyPlan.ts):
//   positions  goal = the daily goal (a lapsed supporter's goal past 20
//              reads as its free cap, effectiveGoals), due = tactic +
//              endgame positions due (openings excluded), today = first
//              attempts in today's training sessions
//   openings   goal = min(openingsPerDay(level), live opening drills):
//              1 / 3 / 3 / 5 by plan, custom 3; due = those
//              due, today = drills reviewed on the player's local today
//   endgames   goal = min(playoutsPerDay(level), live scenarios), due = scenarios
//              due, today = play-outs finished today
//   lesson     the followed course's next open lesson, or the one finished
//              today (facts/lesson.ts loadLessonStates, shared with feature 12)
//   games      the games goal
// The constants are copies of src/lib/dailyGoal.ts (parity: plan.test.ts).
// One statement per chunk of players, plus the shared lesson/perk reads.

import { planOrder, sanitizePlanPrefs } from '../../../../src/lib/planPrefs';
import { sanitizeOnboardingAnswers } from '../../../../src/lib/onboardingQuestions';
import { DAY, localTime } from '../rules/time';
import type { PlanFacts } from '../templates/types';
import { allForUsers } from './batch';
import { loadLessonStates, playersWithPerks } from './lesson';
import type { ContentLoader, LoaderRow } from './types';

/** src/lib/dailyGoal.ts OPENINGS_BY_LEVEL. */
export const OPENINGS_BY_LEVEL: Record<string, number> = { casual: 1, regular: 3, serious: 3, obsessed: 5, custom: 3 };
/** src/lib/dailyGoal.ts openingsPerDay. */
export function openingsPerDay(level: string | null | undefined): number {
  return OPENINGS_BY_LEVEL[level ?? 'regular'] ?? OPENINGS_BY_LEVEL.regular;
}
/** src/lib/dailyGoal.ts PLAYOUTS_BY_LEVEL. */
export const PLAYOUTS_BY_LEVEL: Record<string, number> = { casual: 1, regular: 2, serious: 2, obsessed: 2, custom: 2 };
/** src/lib/dailyGoal.ts playoutsPerDay. */
export function playoutsPerDay(level: string | null | undefined): number {
  return PLAYOUTS_BY_LEVEL[level ?? 'regular'] ?? PLAYOUTS_BY_LEVEL.regular;
}
/** src/lib/dailyGoal.ts FREE_MAX_*: bigger goals are Supporter plans. */
export const FREE_MAX_POSITIONS = 20;
export const FREE_MAX_OPENINGS = 5;
export const FREE_MAX_ENDGAMES = 2;

/** A JSON TEXT column of the facts row, parsed (null when empty or broken). */
function json(v: string | null | undefined): unknown {
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

interface PlanRow {
  user_id: string;
  m: 'open' | 'eg' | 'egp' | 'open_ts' | 'eg_ts' | 'pos_day';
  total: number | null;
  due: number | null;
  ts: string | null;
}

const IN_IDS = 'user_id IN (SELECT id FROM ids)';

/** Opening-drill, scenario and session counts for `rows` (raw; planFor turns them into PlanFacts). */
async function loadCounts(db: D1Database, ids: readonly string[], now: Date): Promise<PlanRow[]> {
  const t = now.toISOString();
  // Wide enough for every timezone's "today" (UTC−12 … UTC+14).
  const since = new Date(now.getTime() - 2 * DAY).toISOString();
  return allForUsers<PlanRow>(
    db,
    ids,
    (ph) => `WITH ids(id) AS (SELECT value FROM json_each(json_array(${ph})))
      SELECT user_id, 'open' AS m, count(*) AS total,
             sum(CASE WHEN next_drill_at <= ? THEN 1 ELSE 0 END) AS due, NULL AS ts
        FROM blunders WHERE kind = 'opening' AND retired_at IS NULL AND ${IN_IDS} GROUP BY user_id
      UNION ALL
      SELECT user_id, 'eg', count(*),
             sum(CASE WHEN next_drill_at IS NULL OR next_drill_at <= ? THEN 1 ELSE 0 END), NULL
        FROM endgame_scenarios WHERE retired_at IS NULL AND ${IN_IDS} GROUP BY user_id
      UNION ALL
      SELECT user_id, 'egp', count(*), sum(CASE WHEN next_drill_at <= ? THEN 1 ELSE 0 END), NULL
        FROM endgame_practice WHERE ${IN_IDS} GROUP BY user_id
      UNION ALL
      SELECT user_id, 'open_ts', NULL, NULL, last_drilled_at
        FROM blunders WHERE kind = 'opening' AND retired_at IS NULL AND last_drilled_at >= ? AND ${IN_IDS}
      UNION ALL
      SELECT user_id, 'eg_ts', NULL, NULL, last_played_at
        FROM endgame_scenarios WHERE retired_at IS NULL AND last_played_at >= ? AND ${IN_IDS}
      UNION ALL
      SELECT user_id, 'eg_ts', NULL, NULL, last_played_at
        FROM endgame_practice WHERE last_played_at >= ? AND ${IN_IDS}
      UNION ALL
      SELECT user_id, 'pos_day', sum(blunders_attempted), NULL, local_date
        FROM training_sessions WHERE local_date >= ? AND ${IN_IDS} GROUP BY user_id, local_date`,
    [],
    [t, t, t, since, since, since, since.slice(0, 10)],
  );
}

/** PlanFacts for one player from their count rows (pure; plan.test.ts). */
export function planFor(
  row: Pick<LoaderRow, 'facts'>,
  counts: readonly PlanRow[],
  today: string,
  opts: { perks: boolean; lesson: PlanFacts['lesson'] },
): PlanFacts {
  const f = row.facts;
  const tz = f.timezone;
  const isToday = (iso: string | null) => !!iso && localTime(new Date(iso), tz).today === today;
  let openTotal = 0;
  let openDue = 0;
  let egDue = 0;
  let openToday = 0;
  let egToday = 0;
  let posToday = 0;
  for (const c of counts) {
    if (c.m === 'open') {
      openTotal = Number(c.total) || 0;
      openDue = Number(c.due) || 0;
    } else if (c.m === 'eg' || c.m === 'egp') {
      egDue += Number(c.due) || 0;
    } else if (c.m === 'open_ts' && isToday(c.ts)) openToday++;
    else if (c.m === 'eg_ts' && isToday(c.ts)) egToday++;
    else if (c.m === 'pos_day' && c.ts === today) posToday += Number(c.total) || 0;
  }
  const stored = Number(f.positions_goal);
  const positionsGoal = !opts.perks && stored > FREE_MAX_POSITIONS ? FREE_MAX_POSITIONS : stored;
  // The player's own plan (profiles.daily_plan): goals kept, order and counts.
  const prefs = sanitizePlanPrefs(json(f.daily_plan));
  const order = planOrder(prefs, sanitizeOnboardingAnswers(json(f.onboarding_answers))?.focus);
  const own = (n: number | undefined, level: number, free: number) => (n == null ? level : opts.perks ? n : Math.min(n, free));
  return {
    order,
    positions: { goal: positionsGoal, due: Number(f.due_now) || 0, today: posToday },
    openings: { goal: Math.min(own(prefs?.openings, openingsPerDay(f.commitment_level), FREE_MAX_OPENINGS), openTotal), due: openDue, today: openToday },
    // Always doable: the app has practice endgames for everyone (endgame_practice, 0028).
    endgames: { goal: own(prefs?.endgames, playoutsPerDay(f.commitment_level), FREE_MAX_ENDGAMES), due: egDue, today: egToday },
    lesson: opts.lesson,
    games: { goal: Number(f.games_goal) || 0 },
  };
}

export const planLoader: ContentLoader<'plan'> = {
  field: 'plan',
  kinds: ['welcome', 'daily_plan', 'streak_at_risk', 'winback'],
  async load(db, rows, now) {
    const ids = rows.map((r) => r.userId);
    // Perks matter only for goals past the free caps.
    const bigGoals = rows
      .filter((r) => {
        const prefs = sanitizePlanPrefs(json(r.facts.daily_plan));
        return (
          Number(r.facts.positions_goal) > FREE_MAX_POSITIONS ||
          (prefs?.openings ?? 0) > FREE_MAX_OPENINGS ||
          (prefs?.endgames ?? 0) > FREE_MAX_ENDGAMES
        );
      })
      .map((r) => r.userId);
    const [counts, lessons, perks] = await Promise.all([loadCounts(db, ids, now), loadLessonStates(db, ids, now), playersWithPerks(db, bigGoals, now)]);
    const byUser = new Map<string, PlanRow[]>();
    for (const c of counts) byUser.set(c.user_id, [...(byUser.get(c.user_id) ?? []), c]);
    const out = new Map<string, PlanFacts>();
    for (const r of rows) {
      const today = localTime(now, r.facts.timezone).today;
      const s = lessons.get(r.userId);
      let lesson: PlanFacts['lesson'] = null;
      if (s) {
        // The app's step: shown while a lesson is open, or done once one was finished today.
        const doneToday = s.done.some((d) => d.localDate === today);
        const day = doneToday ? s.lastDoneDay : s.nextOpen;
        const info = day != null ? s.course.days.find((d) => d.day === day) : undefined;
        if (info) lesson = { courseTitle: s.course.title, day: info.day, title: info.title, slug: s.course.slug, ...(doneToday ? { doneToday: true } : {}) };
      }
      out.set(r.userId, planFor(r, byUser.get(r.userId) ?? [], today, { perks: perks.has(r.userId), lesson }));
    }
    return out;
  },
};
