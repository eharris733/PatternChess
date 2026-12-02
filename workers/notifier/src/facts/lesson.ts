// Feature 12: course lessons (and the plan's "Today's lesson" step, feature 5).
//
//   loadLessonStates   shared by every loader here and by facts/plan.ts: the
//                      followed course (course_focus) if production shows it
//                      (courses.ts mailableCourse), its finished days
//                      (course_progress) and the next lesson that is open
//                      (pacing as src/lib/coursePacing.ts: no waiting). A
//                      supporter-only day (> FREE_COURSE_DAYS) counts as open
//                      only for players with Supporter perks, like the app's
//                      plan step; free players are never mailed a locked day.
//                      Two statements per chunk of players: focus + progress,
//                      and perks (only for players whose next day needs them).
//   decision stage     LessonOpenDecision for rules/lesson_open.ts.
//   content stage      EmailData.lesson: titles, creator, takeaway (days 1–2;
//                      later days live in KV, so title only) and the matching
//                      mistakes from the player's games (facts/courseMatch.ts).

import { isSupporterDay, mailableCourse, nextCourseDay, type DayDone, type WorkerCourse } from '../courses';
import { localTime } from '../rules/time';
import type { LessonFacts } from '../templates/types';
import { allForUsers } from './batch';
import { countCourseMistakes } from './courseMatch';
import type { CandidateFacts, ContentLoader, DecisionLoader } from './types';

/** What rules/lesson_open.ts needs. */
export interface LessonOpenDecision {
  slug: string;
  /** The lesson that is open and not yet done. */
  day: number;
  /** The player's local date of their latest finished lesson in this course, null = none yet. */
  lastDoneLocalDate: string | null;
}

export interface LessonState {
  course: WorkerCourse;
  done: DayDone[];
  /** The next lesson the player may open now, null when none (finished, or a supporter day for a free player). */
  nextOpen: number | null;
  lastDoneLocalDate: string | null;
  /** Highest finished day (0 = none). */
  lastDoneDay: number;
}

const PERK_STATUSES = ['active', 'trialing', 'past_due'];

/** Players (of `ids`) with Supporter perks: a perk-status subscription, an active grant or an App Store subscription. */
export async function playersWithPerks(db: D1Database, ids: readonly string[], now: Date): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const t = now.toISOString();
  const rows = await allForUsers<{ user_id: string }>(
    db,
    ids,
    (ph) => `WITH ids(id) AS (SELECT value FROM json_each(json_array(${ph})))
             SELECT user_id FROM supporters
              WHERE status IN (${PERK_STATUSES.map((s) => `'${s}'`).join(', ')}) AND user_id IN (SELECT id FROM ids)
             UNION
             SELECT user_id FROM supporter_grants
              WHERE starts_at <= ? AND ends_at > ? AND user_id IN (SELECT id FROM ids)
             UNION
             SELECT user_id FROM apple_subscriptions
              WHERE revoked_at IS NULL AND expires_at > ? AND user_id IN (SELECT id FROM ids)`,
    [],
    [t, t, t],
  );
  return new Set(rows.map((r) => r.user_id));
}

/** The followed, mailable course of each player in `ids` (players without one are absent). */
export async function loadLessonStates(db: D1Database, ids: readonly string[], now: Date): Promise<Map<string, LessonState>> {
  const out = new Map<string, LessonState>();
  if (ids.length === 0) return out;
  const rows = await allForUsers<{ user_id: string; course_slug: string; day: number | null; local_date: string | null }>(
    db,
    ids,
    (ph) => `SELECT f.user_id, f.course_slug, p.day, p.local_date
             FROM course_focus f
             LEFT JOIN course_progress p ON p.user_id = f.user_id AND p.course_slug = f.course_slug
             WHERE f.user_id IN (${ph})`,
  );
  const byUser = new Map<string, { course: WorkerCourse; done: DayDone[] }>();
  for (const r of rows) {
    const course = mailableCourse(r.course_slug);
    if (!course) continue;
    const entry = byUser.get(r.user_id) ?? { course, done: [] };
    if (r.day != null && r.local_date) entry.done.push({ day: Number(r.day), localDate: r.local_date });
    byUser.set(r.user_id, entry);
  }
  const needPerks: string[] = [];
  const next = new Map<string, number | null>();
  for (const [userId, { course, done }] of byUser) {
    const n = nextCourseDay(course.days.length, done);
    const open = n?.status === 'open' ? n.day : null;
    next.set(userId, open);
    if (open != null && isSupporterDay(open)) needPerks.push(userId);
  }
  const perks = await playersWithPerks(db, needPerks, now);
  for (const [userId, { course, done }] of byUser) {
    let open = next.get(userId) ?? null;
    if (open != null && isSupporterDay(open) && !perks.has(userId)) open = null;
    const last = done.reduce<DayDone | null>((m, d) => (m == null || d.day > m.day ? d : m), null);
    out.set(userId, {
      course,
      done,
      nextOpen: open,
      lastDoneLocalDate: done.reduce<string | null>((m, d) => (m == null || d.localDate > m ? d.localDate : m), null),
      lastDoneDay: last?.day ?? 0,
    });
  }
  return out;
}

export const lessonOpenDecisionLoader: DecisionLoader<'lessonOpen'> = {
  field: 'lessonOpen',
  async load(db, facts: readonly CandidateFacts[], now) {
    const states = await loadLessonStates(
      db,
      facts.map((f) => f.id),
      now,
    );
    const out = new Map<string, LessonOpenDecision>();
    for (const [userId, s] of states) {
      if (s.nextOpen != null) out.set(userId, { slug: s.course.slug, day: s.nextOpen, lastDoneLocalDate: s.lastDoneLocalDate });
    }
    return out;
  },
};

/** How the mistakes line names the course's idea (copy/lesson_open). */
export function mistakesScope(course: WorkerCourse): NonNullable<LessonFacts['mistakesScope']> {
  const { type, keys, endgameType } = course.topic;
  if (type === 'opening') return 'opening';
  if (type === 'motif') return 'pattern';
  if (endgameType) return 'endgames';
  return keys[0] === 'opening' ? 'phase-opening' : keys[0] === 'endgame' ? 'phase-endgame' : 'phase-middlegame';
}

/** The EmailData.lesson for `day` of `course` (mistakes filled in by the loader). */
export function lessonFacts(course: WorkerCourse, day: number, matchingMistakes: number): LessonFacts | null {
  const d = course.days.find((x) => x.day === day);
  if (!d) return null;
  return {
    courseTitle: course.title,
    creatorName: course.creator.name,
    creatorUrl: course.creator.channelUrl,
    day,
    title: d.title,
    takeaway: d.takeaway ?? '',
    matchingMistakes,
    slug: course.slug,
    mistakesScope: mistakesScope(course),
    totalDays: course.days.length,
  };
}

export const lessonLoader: ContentLoader<'lesson'> = {
  field: 'lesson',
  kinds: ['lesson_open', 'daily_plan'],
  async load(db, rows, now) {
    const out = new Map<string, LessonFacts>();
    // A lesson_open row carries the decided lesson in its meta; any other row
    // (daily_plan, previews) gets the followed course's next open lesson.
    const states = await loadLessonStates(
      db,
      rows.map((r) => r.userId),
      now,
    );
    const picked = new Map<string, { course: WorkerCourse; day: number }>();
    for (const r of rows) {
      const meta = r.decision.meta as { slug?: unknown; day?: unknown } | null;
      const metaCourse = r.kind === 'lesson_open' && typeof meta?.slug === 'string' ? mailableCourse(meta.slug) : null;
      if (metaCourse && typeof meta?.day === 'number') {
        picked.set(r.userId, { course: metaCourse, day: meta.day });
        continue;
      }
      const s = states.get(r.userId);
      if (s?.nextOpen != null) picked.set(r.userId, { course: s.course, day: s.nextOpen });
    }
    // Mistakes: one batched count per course.
    const byCourse = new Map<string, { course: WorkerCourse; ids: string[] }>();
    for (const [userId, { course }] of picked) {
      const e = byCourse.get(course.slug) ?? { course, ids: [] };
      e.ids.push(userId);
      byCourse.set(course.slug, e);
    }
    const counts = new Map<string, number>();
    for (const { course, ids } of byCourse.values()) {
      for (const [userId, n] of await countCourseMistakes(db, course, ids)) counts.set(userId, n);
    }
    for (const [userId, { course, day }] of picked) {
      const facts = lessonFacts(course, day, counts.get(userId) ?? 0);
      if (facts) out.set(userId, facts);
    }
    return out;
  },
};

/** The player's local date (for "done today"), from their profile timezone. */
export function localToday(f: Pick<CandidateFacts, 'timezone'>, now: Date): string {
  return localTime(now, f.timezone).today;
}
