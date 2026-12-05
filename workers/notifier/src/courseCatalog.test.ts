// Parity: the Worker's copies of app data and rules (feature 5 + 12).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextDay } from '../../../src/lib/coursePacing';
import { FREE_COURSE_DAYS as APP_FREE_DAYS } from '../../../src/lib/courseCatalog';
import { CASUAL_OPENINGS_PER_DAY as APP_CASUAL_OPENINGS, FREE_MAX_POSITIONS as APP_FREE_MAX, OPENINGS_PER_DAY as APP_OPENINGS, openingsPerDay as appOpeningsPerDay, PLAYOUTS_PER_DAY as APP_PLAYOUTS } from '../../../src/lib/dailyGoal';
// @ts-expect-error plain .mjs script, no types
import { projectCatalog } from '../scripts/gen-courses.mjs';
import { COURSE_CATALOG } from './courseCatalog';
import { FREE_COURSE_DAYS, mailableCourse, nextCourseDay } from './courses';
import { CASUAL_OPENINGS_PER_DAY, FREE_MAX_POSITIONS, OPENINGS_PER_DAY, openingsPerDay, PLAYOUTS_PER_DAY } from './facts/plan';

describe('course catalog copy', () => {
  it('matches src/generated/courses-catalog.json (run: node workers/notifier/scripts/gen-courses.mjs)', () => {
    const app = JSON.parse(readFileSync(new URL('../../../src/generated/courses-catalog.json', import.meta.url), 'utf8'));
    expect(COURSE_CATALOG).toEqual(projectCatalog(app));
    expect(FREE_COURSE_DAYS).toBe(APP_FREE_DAYS);
  });

  it('mails only courses production shows', () => {
    const base = COURSE_CATALOG.courses[0];
    const catalog = (over: object) => ({ freeDays: 2, courses: [{ ...base, ...over }] });
    expect(mailableCourse(base.slug, catalog({ permission: 'granted', interactive: true }))).not.toBeNull();
    expect(mailableCourse(base.slug, catalog({ permission: 'granted', interactive: null }))).not.toBeNull();
    expect(mailableCourse(base.slug, catalog({ permission: 'granted', interactive: false }))).toBeNull();
    expect(mailableCourse(base.slug, catalog({ permission: 'pending', interactive: true }))).toBeNull();
    expect(mailableCourse(base.slug, catalog({ permission: 'declined', interactive: true }))).toBeNull();
    expect(mailableCourse('nope', catalog({ permission: 'granted' }))).toBeNull();
  });

  it('paces lessons like src/lib/coursePacing.ts', () => {
    const sets = [[], [1], [1, 2], [2], [1, 3], [1, 2, 3, 4], [1, 2, 4]];
    for (const days of sets) {
      const done = days.map((day) => ({ day, localDate: '2026-11-30' }));
      const app = nextDay(4, done);
      expect(nextCourseDay(4, done), JSON.stringify(days)).toEqual(app && { day: app.day, status: app.status });
    }
  });
});

describe('daily plan constants', () => {
  it('match src/lib/dailyGoal.ts', () => {
    expect(OPENINGS_PER_DAY).toBe(APP_OPENINGS);
    expect(CASUAL_OPENINGS_PER_DAY).toBe(APP_CASUAL_OPENINGS);
    for (const level of ['casual', 'regular', 'serious', 'obsessed', 'custom', null] as const) {
      expect(openingsPerDay(level)).toBe(appOpeningsPerDay(level));
    }
    expect(PLAYOUTS_PER_DAY).toBe(APP_PLAYOUTS);
    expect(FREE_MAX_POSITIONS).toBe(APP_FREE_MAX);
  });
});
