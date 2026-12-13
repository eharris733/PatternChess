import { describe, expect, it } from 'vitest';
import { ALL_COURSES, courseViewsLabel, visibleCourses, type Course } from './courseCatalog';

describe('visibleCourses (production permission gate)', () => {
  it('ships only granted courses when the preview flag is off', () => {
    const shown = visibleCourses(ALL_COURSES, false);
    expect(shown.every((c) => c.permission.status === 'granted')).toBe(true);
    const granted = ALL_COURSES.filter((c) => c.permission.status === 'granted');
    expect(shown).toHaveLength(granted.length);
  });

  it('adds pending courses only with the preview flag, never declined ones', () => {
    const shown = visibleCourses(ALL_COURSES, true);
    expect(shown.some((c) => c.permission.status === 'declined')).toBe(false);
    const pending = ALL_COURSES.filter((c) => c.permission.status === 'pending');
    for (const c of pending) expect(shown).toContain(c);
  });
});

describe('courseViewsLabel (the creator video\'s view count)', () => {
  const base = ALL_COURSES[0];
  const withVideo = (video: Course['video']): Course => ({ ...base, video });

  it('prints the count as written, with where it was counted', () => {
    expect(courseViewsLabel(withVideo({ title: 'A video', views: '2.7 million', viewsAsOf: '2026-12-13' }))).toBe(
      '2.7 million views on YouTube',
    );
  });

  it('says nothing for a course with no video or no count', () => {
    expect(courseViewsLabel(withVideo(undefined))).toBeNull();
    expect(courseViewsLabel(withVideo({ title: 'A video' }))).toBeNull();
  });

  it('every advertised count in the catalog carries the date it was read', () => {
    for (const c of ALL_COURSES) {
      if (c.video?.views) expect(c.video.viewsAsOf, c.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
