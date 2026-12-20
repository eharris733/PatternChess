/**
 * "Add this course to your daily plan?" is asked once per course, after a
 * finished lesson (2026-12-19). The answer itself lives on the server
 * (`course_focus`); this only remembers, per browser, that we asked.
 */
const key = (uid: string, slug: string) => `pc:course-plan-asked:${uid}:${slug}`;

export function courseAsked(uid: string | undefined, slug: string): boolean {
  if (!uid) return true;
  try {
    return window.localStorage.getItem(key(uid, slug)) === '1';
  } catch {
    return false;
  }
}

export function markCourseAsked(uid: string | undefined, slug: string): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(key(uid, slug), '1');
  } catch {
    // Private mode: it may be asked again after the next lesson.
  }
}
