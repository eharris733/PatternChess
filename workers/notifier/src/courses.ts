// Courses, as far as the emails need them: the catalog copy
// (courseCatalog.ts, generated), which courses production shows, and the
// pacing rule (a port of src/lib/coursePacing.ts nextDay: lessons open in
// order with no waiting; day N+1 opens once day N is done). Parity with the
// app is checked in courseCatalog.test.ts.

import { COURSE_CATALOG } from './courseCatalog';

export interface WorkerCourse {
  slug: string;
  title: string;
  creator: { name: string; channelUrl: string };
  permission: 'granted' | 'pending' | 'declined' | string;
  /** Every day plays out on the board (courses:sync stamps it); null = not stamped. */
  interactive: boolean | null;
  topic: {
    type: 'opening' | 'motif' | 'phase' | string;
    keys: string[];
    color: 'white' | 'black' | string | null;
    endgameType: string | null;
  };
  days: Array<{ day: number; title: string; takeaway: string | null }>;
}

export interface WorkerCatalog {
  freeDays: number;
  courses: WorkerCourse[];
}

export const FREE_COURSE_DAYS = COURSE_CATALOG.freeDays;

/**
 * A course production players can see, so the only kind an email may name:
 * permission granted, and not stamped as video-only (`interactive: false`).
 * Pending courses (shown on preview builds) are never mailed.
 */
export function mailableCourse(slug: string | null | undefined, catalog: WorkerCatalog = COURSE_CATALOG): WorkerCourse | null {
  const c = catalog.courses.find((x) => x.slug === slug);
  if (!c || c.permission !== 'granted' || c.interactive === false) return null;
  return c;
}

export interface DayDone {
  day: number;
  localDate: string;
}

/** The first day not yet done and whether it's open (src/lib/coursePacing.ts nextDay). */
export function nextCourseDay(total: number, done: readonly DayDone[]): { day: number; status: 'open' | 'locked' } | null {
  const finished = new Set(done.map((d) => d.day));
  for (let n = 1; n <= total; n++) {
    if (finished.has(n)) continue;
    return { day: n, status: n === 1 || finished.has(n - 1) ? 'open' : 'locked' };
  }
  return null;
}

export function isSupporterDay(day: number): boolean {
  return day > FREE_COURSE_DAYS;
}
