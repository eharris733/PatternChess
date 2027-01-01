import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCoursePlanDeclined, coursePlanDeclined, markCoursePlanDeclined } from './coursePlanAsk';

describe('course plan opt-out (starting a lesson adds its course unless it was taken out)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a course is followable until it is taken out of the plan, and again once it is added back', () => {
    expect(coursePlanDeclined('u1', 'french')).toBe(false);
    markCoursePlanDeclined('u1', 'french');
    expect(coursePlanDeclined('u1', 'french')).toBe(true);
    // Per player and per course.
    expect(coursePlanDeclined('u2', 'french')).toBe(false);
    expect(coursePlanDeclined('u1', 'caro-kann')).toBe(false);
    clearCoursePlanDeclined('u1', 'french');
    expect(coursePlanDeclined('u1', 'french')).toBe(false);
  });

  it('the old "Not now" answer (same key) still counts as taken out', () => {
    window.localStorage.setItem('pc:course-plan-asked:u1:french', '1');
    expect(coursePlanDeclined('u1', 'french')).toBe(true);
  });

  it('signed out never follows anything', () => {
    expect(coursePlanDeclined(undefined, 'french')).toBe(true);
  });
});
