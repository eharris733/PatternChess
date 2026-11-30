import { Link } from 'react-router-dom';
import clsx from 'clsx';
import type { Course } from '../../lib/courseCatalog';
import { CheckIcon } from '../icons/CheckIcon';
import { CourseThumbnail } from './CourseThumbnail';

/**
 * One course in a list: a YouTube-still cover with the title, creator and
 * lesson count on it (CourseThumbnail), then the summary and progress.
 * `reason` (from courseRecommend) says why it was picked; `onStart` follows
 * the course.
 */
export function CourseCard({
  course,
  doneDays,
  isFocus,
  reason,
  onStart,
  starting,
}: {
  course: Course;
  doneDays: number;
  isFocus: boolean;
  reason?: string;
  onStart?: () => void;
  starting?: boolean;
}) {
  const total = course.days.length;
  const finished = doneDays >= total;
  return (
    <article
      className={clsx('card flex flex-col gap-3', isFocus && 'border-gold-dark')}
      data-testid="course-card"
      data-slug={course.slug}
    >
      <Link
        to={`/courses/${course.slug}`}
        aria-label={`${course.title} with ${course.creator.name}`}
        className={clsx('group -mx-6 -mt-6 block border-b-2', isFocus ? 'border-gold-dark' : 'border-text-primary')}
      >
        <CourseThumbnail course={course} />
      </Link>
      {(isFocus || course.permission.status !== 'granted') && (
        <div className="flex flex-wrap items-center gap-2">
          {isFocus && <span className="label text-gold-dark">Your course</span>}
          {course.permission.status !== 'granted' && (
            <span className="font-mono text-[11px] uppercase tracking-tight text-text-primary" title="Hidden in production until the creator agrees">
              Awaiting creator OK
            </span>
          )}
        </div>
      )}
      {reason && <p className="text-sm font-semibold text-text-primary">{reason}</p>}
      <p className="text-sm text-text-primary">{course.summary}</p>
      <div className="mt-auto flex items-center justify-between gap-3 pt-1">
        <span className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-text-primary">
          {finished && <CheckIcon className="h-3.5 w-3.5 text-correct" />}
          {doneDays > 0 ? `${Math.min(doneDays, total)}/${total} done` : null}
        </span>
        {onStart && !isFocus && !finished ? (
          <button type="button" className="btn-primary h-9 px-4 text-xs" onClick={onStart} disabled={starting} data-testid="course-start">
            {starting ? 'Starting…' : doneDays > 0 ? 'Follow' : 'Start'}
          </button>
        ) : (
          <Link to={`/courses/${course.slug}`} className="btn-outline h-9 px-4 text-xs" data-testid="course-open">
            {finished ? 'Rewatch' : isFocus || doneDays > 0 ? 'Continue' : 'Open'}
          </Link>
        )}
      </div>
    </article>
  );
}
