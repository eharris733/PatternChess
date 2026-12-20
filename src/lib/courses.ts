import { ALL_COURSES, visibleCourses, type Course } from './courseCatalog';
import { MOTIF_LABEL, type Motif } from '../chess/motifs';
import { ENDGAME_TYPE_LABEL } from '../chess/endgameType';

/**
 * Courses waiting on creator permission show in dev and on the Pages preview
 * environment (build var VITE_SHOW_PENDING_COURSES=1), never in production:
 * there only `granted` courses ship. The courses RPCs apply the same rule.
 */
export const SHOW_PENDING_COURSES: boolean =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_PENDING_COURSES === '1';

/** The courses this build offers (the sidebar entry and the dashboard ask need at least one). */
export const AVAILABLE_COURSES: readonly Course[] = visibleCourses(ALL_COURSES, SHOW_PENDING_COURSES);

export function availableCourse(slug: string | null | undefined): Course | null {
  return AVAILABLE_COURSES.find((c) => c.slug === slug) ?? null;
}

/**
 * A course in this build that teaches `family` (and this colour, when the
 * course is for one side): the /openings card's "Learn the …" link.
 */
export function courseForOpening(family: string, color: 'white' | 'black'): Course | null {
  return (
    AVAILABLE_COURSES.find(
      (c) => c.topic.type === 'opening' && c.topic.keys.includes(family) && (!c.topic.color || c.topic.color === color),
    ) ?? null
  );
}

const SIDE = { white: 'White', black: 'Black' } as const;
const PHASE_NAME: Record<string, string> = { opening: 'Opening phase', middlegame: 'Middlegame', endgame: 'Endgames' };

/** Short chip text for a course topic ("Caro-Kann Defense · Black", "Rook endgames", "Allowed fork"). */
export function courseTopicLabel(course: Course): string {
  const { type, keys, color, endgameType } = course.topic;
  if (type === 'opening') return color ? `${keys[0]} · ${SIDE[color]}` : keys[0];
  if (type === 'motif') return MOTIF_LABEL[keys[0] as Motif] ?? keys[0];
  if (endgameType) return ENDGAME_TYPE_LABEL[endgameType];
  return PHASE_NAME[keys[0]] ?? keys[0];
}

/** The kind of course, for the thumbnail chip ("Opening · Black", "Tactics", "Rook endgames"). */
export function courseKindLabel(course: Course): string {
  const { type, color } = course.topic;
  if (type === 'opening') return color ? `Opening · ${SIDE[color]}` : 'Opening';
  if (type === 'motif') return 'Tactics';
  return courseTopicLabel(course);
}

/** The video a course's thumbnail comes from: its first lesson's (free days carry a youtubeId). */
export function courseThumbnailVideo(course: Course): string | null {
  return course.days.find((d) => d.youtubeId)?.youtubeId ?? null;
}

/** YouTube's still for a video (`sddefault`, `hqdefault`, `mqdefault`, …). */
export function youtubeThumbnailUrl(videoId: string, quality: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${quality}.jpg`;
}

/** Section headings on /courses, by topic type. */
export const COURSE_TYPE_HEADING: Record<Course['topic']['type'], string> = {
  opening: 'Openings',
  motif: 'Tactics',
  phase: 'Game phases',
};

/** A visible course on this kind of endgame, for "Learn more" on /endgames. */
export function courseForEndgame(type: string): Course | null {
  return AVAILABLE_COURSES.find((c) => c.topic.type === 'phase' && c.topic.endgameType === type) ?? null;
}
