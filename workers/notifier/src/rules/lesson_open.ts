// lesson_open (feature 12): the next lesson of the course the player follows
// is open (facts/lesson.ts: a course production shows, the next day by
// src/lib/coursePacing.ts, supporter days only for players with perks).
// Reminders on, < 6 unanswered reminders, and no lesson finished today (they
// are in the middle of it: the app already shows the next one). Only for
// players still around:
//   - course activity (a lesson finished, or any training: win-back's
//     lastTrainedLocal) within LESSON_RECENT_DAYS local days, so a deploy never
//     mails a backlog to long-gone followers;
//   - never past the win-back sequence (last training more than
//     WINBACK_LAST_DAY local days ago): those players get nothing until they
//     train again.
// Once per lesson:
//   { kind: 'lesson_open', dedupeKey: 'lesson:<slug>:<day>', meta: { slug, day } }
import { lastTrainedLocal, WINBACK_LAST_DAY } from '../facts/winback';
import { daysBetween } from './time';
import type { Rule } from './types';

/** A lesson_open goes only to players with course activity (a lesson or training) this many local days back. */
export const LESSON_RECENT_DAYS = 14;

export function lessonDedupeKey(slug: string, day: number): string {
  return `lesson:${slug}:${day}`;
}

export const lessonOpenRule: Rule = {
  kind: 'lesson_open',
  check: ({ f, local, unanswered, remindersOn, extras }) => {
    const l = extras.lessonOpen;
    if (!l || !remindersOn || unanswered >= 6) return null;
    if (l.lastDoneLocalDate === local.today) return null;
    const trained = lastTrainedLocal(f);
    if (trained != null && daysBetween(trained, local.today) > WINBACK_LAST_DAY) return null;
    const recent = [l.lastDoneLocalDate, trained].some((d) => d != null && daysBetween(d, local.today) <= LESSON_RECENT_DAYS);
    if (!recent) return null;
    const dedupeKey = lessonDedupeKey(l.slug, l.day);
    if (extras.sentKeys?.has(dedupeKey)) return null;
    return { kind: 'lesson_open', dedupeKey, meta: { slug: l.slug, day: l.day } };
  },
};
