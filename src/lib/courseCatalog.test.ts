import { describe, expect, it } from 'vitest';
import { ALL_COURSES, visibleCourses, type Course } from './courseCatalog';

describe('visibleCourses (production permission gate)', () => {
  it('ships only granted courses when the preview flag is off', () => {
    const shown = visibleCourses(ALL_COURSES, false);
    expect(shown.every((c) => c.permission.status === 'granted')).toBe(true);
    const granted = ALL_COURSES.filter((c) => c.permission.status === 'granted' && c.interactive);
    expect(shown).toHaveLength(granted.length);
  });

  it('adds pending courses only with the preview flag, never declined ones', () => {
    const shown = visibleCourses(ALL_COURSES, true);
    expect(shown.some((c) => c.permission.status === 'declined')).toBe(false);
    const pending = ALL_COURSES.filter((c) => c.permission.status === 'pending' && c.interactive);
    for (const c of pending) expect(shown).toContain(c);
  });

  it('hides a course with any video-only day, whatever its permission', () => {
    const base = ALL_COURSES[0];
    const granted: Course = { ...base, permission: { status: 'granted', date: '2026-11-26' } };
    expect(visibleCourses([{ ...granted, interactive: false }], true)).toEqual([]);
    expect(visibleCourses([{ ...granted, interactive: undefined }], false)).toEqual([]);
    expect(visibleCourses([{ ...granted, interactive: true }], false)).toHaveLength(1);
    expect(visibleCourses(ALL_COURSES, true).every((c) => c.interactive)).toBe(true);
  });
});
