import { rpc } from '../../lib/api';
import type { CourseSegment } from '../../lib/courseCatalog';
import type { DayDone } from '../../lib/coursePacing';

// Server side: functions/_shared/rpc/courses.ts (`courses.*`).

interface ProgressRow {
  course_slug: string;
  day: number;
  local_date: string;
  completed_at: string;
}

/** The place inside a half-done lesson: the chapter, the moves found in it, and the whole lesson's count. */
export interface LessonPlace {
  day: number;
  chapter: number;
  moves: number;
  found: number;
  total: number;
  /** Where the lesson's video stopped (seconds into the video). */
  videoAt?: number | null;
}

export interface CourseProgress {
  /** The course the player follows (its lesson joins the daily plan), or null. */
  focus: string | null;
  /** Finished lessons per course slug. */
  byCourse: Map<string, DayDone[]>;
  /** The half-done lesson per course slug. */
  places: Map<string, LessonPlace>;
}

function group(rows: readonly ProgressRow[]): Map<string, DayDone[]> {
  const out = new Map<string, DayDone[]>();
  for (const r of rows) {
    const list = out.get(r.course_slug) ?? [];
    list.push({ day: r.day, localDate: r.local_date });
    out.set(r.course_slug, list);
  }
  return out;
}

export async function getCourseProgress(): Promise<CourseProgress> {
  const data = await rpc<{ focus: string | null; days: ProgressRow[]; places?: (LessonPlace & { course_slug: string; video_at?: number | null })[] }>(
    'courses.progress',
  );
  const places = new Map<string, LessonPlace>();
  for (const { course_slug, day, chapter, moves, found, total, video_at } of data?.places ?? []) {
    places.set(course_slug, { day, chapter, moves, found, total, videoAt: video_at ?? null });
  }
  return { focus: data?.focus ?? null, byCourse: group(data?.days ?? []), places };
}

/** Keeps the place inside the lesson the player is on (`keepalive`: the page may be closing). */
export async function saveLessonPlace(slug: string, place: LessonPlace): Promise<void> {
  await rpc('courses.savePlace', { slug, ...place }, { keepalive: true });
}

/** Marks a lesson finished on the player's local date; returns that course's finished days. */
export async function completeCourseDay(slug: string, day: number, localDate: string): Promise<DayDone[]> {
  const rows = await rpc<ProgressRow[]>('courses.completeDay', { slug, day, localDate });
  return group(rows ?? []).get(slug) ?? [];
}

export async function setCourseFocus(slug: string | null): Promise<string | null> {
  return (await rpc<{ focus: string | null }>('courses.setFocus', { slug }))?.focus ?? null;
}

/** A supporter-only lesson (throws ApiError 403 `supporters_only` / `not_open` otherwise). */
export async function getCourseDayContent(slug: string, day: number): Promise<CourseSegment> {
  const d = await rpc<{
    youtubeId: string;
    start: number | null;
    end: number | null;
    takeaway: string;
    lesson?: string | null;
    lessonStudy?: unknown;
  }>('courses.dayContent', { slug, day });
  return {
    youtubeId: d.youtubeId,
    ...(d.start != null ? { start: d.start } : {}),
    ...(d.end != null ? { end: d.end } : {}),
    takeaway: d.takeaway,
    ...(d.lesson ? { lesson: d.lesson } : {}),
    ...(d.lessonStudy ? { lessonStudy: d.lessonStudy } : {}),
  };
}
