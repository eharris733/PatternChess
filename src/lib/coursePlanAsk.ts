/**
 * Starting a lesson puts its course in the daily plan (2026-12-30), unless the
 * player took that course out of the plan before: removing it is remembered
 * per browser here, and adding it back forgets it. The plan itself lives on
 * the server (`course_focus`). The key predates this: it held the old
 * "Add this course to your daily plan?" answer, and a "Not now" there still
 * counts as a removal.
 */
const key = (uid: string, slug: string) => `pc:course-plan-asked:${uid}:${slug}`;

/** True when the player took this course out of the plan (or said "Not now" to the old ask). */
export function coursePlanDeclined(uid: string | undefined, slug: string): boolean {
  if (!uid) return true;
  try {
    return window.localStorage.getItem(key(uid, slug)) === '1';
  } catch {
    return false;
  }
}

export function markCoursePlanDeclined(uid: string | undefined, slug: string): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(key(uid, slug), '1');
  } catch {
    // Private mode: a later lesson may add it back.
  }
}

export function clearCoursePlanDeclined(uid: string | undefined, slug: string): void {
  if (!uid) return;
  try {
    window.localStorage.removeItem(key(uid, slug));
  } catch {
    // Nothing to forget.
  }
}
