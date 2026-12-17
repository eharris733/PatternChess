import type { LearnStudy } from '../models/learn';
import { useLayoutEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { BackLink } from '../components/BackLink';
import { Skeleton } from '../components/Skeleton';
import { CheckIcon } from '../components/icons/CheckIcon';
import { HeartIcon } from '../components/icons/HeartIcon';
import { LockIcon } from '../components/icons/LockIcon';
import { LessonPlayer } from '../components/courses/LessonPlayer';
import {
  YouTubeEmbed,
  useYouTubePlayer,
  youtubeIdFromUrl,
  youtubeWatchUrl,
  type YouTubePlayer,
} from '../components/youtube/YouTubeEmbed';
import { availableCourse, courseTopicLabel } from '../lib/courses';
import { courseViewsLabel, isSupporterDay, type Course, type CourseSegment } from '../lib/courseCatalog';
import { hasLesson } from '../lib/courseLessons';
import { dayStatuses, nextDay, type DayStatus } from '../lib/coursePacing';
import {
  useCompleteCourseDay,
  useCourseDayContent,
  useCourseLesson,
  useCourseProgress,
  useCourseToday,
  useSetCourseFocus,
} from '../hooks/useCourses';
import { useSupporter } from '../hooks/useSupporter';
import { ApiError } from '../lib/api';
import { track } from '../lib/analytics';
import { reloadForVideoFrames } from '../lib/videoFrames';

function DayList({
  course,
  statuses,
  current,
  isSupporter,
}: {
  course: Course;
  statuses: DayStatus[];
  current: number;
  isSupporter: boolean;
}) {
  return (
    <ol className="flex flex-col divide-y-2 divide-text-primary/10 border-y-2 border-text-primary/10" data-testid="course-days">
      {course.days.map((d, i) => {
        const status = statuses[i];
        const gated = isSupporterDay(d.day) && !isSupporter;
        return (
          <li key={d.day}>
            <Link
              to={`/courses/${course.slug}/${d.day}`}
              data-testid="course-day-link"
              data-status={status}
              aria-current={d.day === current ? 'page' : undefined}
              className={clsx(
                'flex items-center gap-3 px-2 py-2.5 text-sm transition-colors hover:bg-accent/10',
                d.day === current && 'bg-accent/15 shadow-[inset_3px_0_0_rgb(var(--accent))]',
              )}
            >
              <span
                className={clsx(
                  'flex h-6 w-6 shrink-0 items-center justify-center border-2 font-mono text-xs',
                  status === 'done'
                    ? 'border-correct bg-correct/15 text-correct'
                    : status === 'open'
                      ? 'border-gold-dark text-gold-dark'
                      : 'border-text-primary/25 text-text-primary',
                )}
              >
                {status === 'done' ? <CheckIcon className="h-4 w-4" /> : d.day}
              </span>
              <span className="flex-1 min-w-0 text-text-primary">{d.title}</span>
              {gated ? (
                <HeartIcon className="h-3.5 w-3.5 shrink-0" title="For supporters" />
              ) : status === 'locked' ? (
                <LockIcon className="h-3.5 w-3.5 shrink-0 text-text-primary" />
              ) : null}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** A watch-only lesson: the clip (embedded with credit, never re-hosted) and a link out. */
function LessonVideo({ player, segment, title }: { player: YouTubePlayer; segment: CourseSegment; title: string }) {
  return (
    <div className="card !p-3 flex flex-col gap-2">
      <YouTubeEmbed player={player} title={title} testId="course-video" />
      <a
        href={youtubeWatchUrl(segment.youtubeId, segment.start)}
        target="_blank"
        rel="noopener noreferrer"
        className="self-end text-xs text-text-primary underline"
      >
        Watch on YouTube
      </a>
    </div>
  );
}

function Takeaway({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-1" data-testid="course-takeaway">
      <span className="label">The takeaway</span>
      <p className="text-text-primary leading-relaxed">{text}</p>
    </div>
  );
}

/**
 * /courses/:slug/:day?: one course day — the lesson, then "Next lesson".
 *
 * With an interactive lesson (an annotated PGN of the video, `segment.lesson`)
 * you play through the creator's positions on the board, the clip on demand;
 * otherwise you watch the clip and read the takeaway. Finishing it marks the
 * day done. Lessons open in order with no waiting: the next one is ready as
 * soon as this one is done. Days past the free ones are for supporters.
 */
export function CourseDayRoute() {
  const { slug, day: dayParam } = useParams();
  // Safari and Firefox can't show the clip in a cross-origin isolated page:
  // course days are served without COEP, so a visit from inside the app reloads once.
  useLayoutEffect(() => {
    reloadForVideoFrames();
  }, [slug, dayParam]);
  const course = availableCourse(slug);
  const progress = useCourseProgress();
  const today = useCourseToday();
  const supporter = useSupporter();
  const complete = useCompleteCourseDay();
  const setFocus = useSetCourseFocus();
  // Replaying a finished lesson's drill.
  const [replay, setReplay] = useState(false);

  const total = course?.days.length ?? 0;
  const done = (course && progress.data?.byCourse.get(course.slug)) || [];
  const statuses = dayStatuses(total, done);
  const day = Number(dayParam);
  const validDay = Number.isInteger(day) && day >= 1 && day <= total;
  const status: DayStatus = validDay ? statuses[day - 1] : 'locked';
  const supporterDay = validDay && isSupporterDay(day);
  const gated = supporterDay && !supporter.isSupporter;
  const watchable = validDay && (status === 'open' || status === 'done') && !gated;
  const lockedContent = useCourseDayContent(course?.slug ?? '', day, !!course && watchable && supporterDay && !supporter.isPending);
  const meta = validDay ? course!.days[day - 1] : null;
  const segment: CourseSegment | null = !watchable
    ? null
    : supporterDay
      ? (lockedContent.data ?? null)
      : meta?.youtubeId
        ? { youtubeId: meta.youtubeId, start: meta.start, end: meta.end, takeaway: meta.takeaway ?? '', lesson: meta.lesson }
        : null;
  // A supporter day brings its lesson with the day content (KV); a free day's
  // lesson is a lazy chunk of the bundle.
  const inlineLesson = (segment?.lessonStudy as LearnStudy | undefined) ?? null;
  const lessonSlug = !inlineLesson && segment?.lesson && hasLesson(segment.lesson) ? segment.lesson : null;
  const bundledLesson = useCourseLesson(lessonSlug);
  const lessonData = inlineLesson ?? bundledLesson.data ?? null;
  const lessonVideoId = lessonData?.source ? youtubeIdFromUrl(lessonData.source.url) : null;
  const player = useYouTubePlayer(segment?.youtubeId ?? null, { start: segment?.start, end: segment?.end });

  if (!course) {
    return (
      <div className="max-w-3xl mx-auto flex flex-col gap-4">
        <BackLink to="/courses" label="Courses" />
        <p className="text-text-primary">That course isn't available.</p>
      </div>
    );
  }
  if (progress.isPending) return <Skeleton className="h-96 w-full max-w-5xl mx-auto" />;
  if (!validDay) {
    const next = nextDay(total, done);
    return <Navigate to={`/courses/${course.slug}/${next?.day ?? total}`} replace />;
  }

  const isFocus = progress.data?.focus === course.slug;
  const lessonDone = status === 'done';
  const justFinished = complete.isSuccess && complete.variables?.day === day;
  const finishedCourse = done.length >= total;
  const nextMeta = day < total ? course.days[day] : null;
  const dayTitle = `${course.title}, day ${day}: ${meta!.title}`;

  const showNext = () =>
    requestAnimationFrame(() =>
      document.querySelector('[data-testid=course-next-lesson]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  const markDone = () => {
    setReplay(false);
    if (lessonDone) {
      showNext();
      return;
    }
    complete.mutate(
      { slug: course.slug, day, localDate: today },
      {
        onSuccess: () => {
          track('course_day_completed', { course_slug: course.slug, course_day: day, is_supporter_day: supporterDay });
          // Finishing a lesson means you're following the course: its next lesson joins the daily plan.
          if (!progress.data?.focus) setFocus.mutate(course.slug);
          showNext();
        },
      },
    );
  };

  const completeError =
    complete.error instanceof ApiError && complete.error.code === 'not_open'
      ? 'Finish the lesson before this one first.'
      : complete.error
        ? "Couldn't save that. Try again in a moment."
        : null;
  const contentError =
    lockedContent.error instanceof ApiError && lockedContent.error.code === 'not_open'
      ? 'Finish the lesson before this one first.'
      : lockedContent.error
        ? "This lesson isn't loading right now. Try again in a moment."
        : null;

  // After a finished lesson: the next one, right away.
  const nextStep = (
    <div className="flex flex-wrap items-center gap-3" data-testid="course-next-lesson">
      {nextMeta ? (
        <>
          <Link to={`/courses/${course.slug}/${day + 1}`} className="btn-primary" onClick={() => setReplay(false)}>
            Next lesson
          </Link>
          <span className="text-sm text-text-primary">
            Day {day + 1}: {nextMeta.title}
          </span>
        </>
      ) : (
        <>
          <span className="flex items-center gap-2 text-sm font-semibold text-text-primary" data-testid="course-finished">
            {finishedCourse ? 'Course finished. Well played.' : 'That was the last lesson.'}
          </span>
          <Link to="/courses" className="btn-outline">
            All courses
          </Link>
        </>
      )}
    </div>
  );

  let lessonStep: React.ReactNode;
  // The interactive lesson is on screen (laid out full width, below).
  let drilling = false;
  if (status === 'locked') {
    lessonStep = (
      <section className="card text-text-primary" data-testid="course-day-locked">
        Finish day {day - 1} first. Lessons open in order, and each one is ready as soon as the last is done.
      </section>
    );
  } else if (gated) {
    lessonStep = (
      <section className="card flex flex-col gap-3 border-gold-dark" data-testid="course-supporter-gate">
        <p className="flex items-center gap-2 font-semibold">
          <HeartIcon className="h-4 w-4" />
          Day {day} onward is for supporters.
        </p>
        <p className="text-sm text-text-primary">
          From $5 a month (billed annually), supporters keep PatternChess running and get every lesson in every course.
        </p>
        <div>
          <Link to="/supporter" className="btn-primary">
            Become a supporter
          </Link>
        </div>
      </section>
    );
  } else if (!segment || (lessonSlug && bundledLesson.isPending)) {
    lessonStep = contentError ? (
      <p className="card text-text-primary">{contentError}</p>
    ) : (
      <Skeleton className="aspect-video w-full" />
    );
  } else if (lessonData && (!lessonDone || replay || !justFinished)) {
    // A day with a lesson is always on the board, finished or not; only the
    // moment you finish it does the page step aside for "Lesson done".
    drilling = true;
    lessonStep = (
      <div className="flex flex-col gap-3" data-testid="course-lesson-drill">
        <LessonPlayer
          key={replay ? 'replay' : 'first'}
          study={lessonData}
          // The lesson's [%ts] moments point into its own source video: share
          // the day's clip only when it is that video.
          video={lessonVideoId === segment.youtubeId ? player : undefined}
          videoTitle={dayTitle}
          finishLabel={lessonDone ? 'Done' : 'Finish the lesson'}
          onFinish={markDone}
          back={{ to: '/courses', label: 'Courses' }}
        />
        {completeError && <span className="text-sm text-incorrect">{completeError}</span>}
      </div>
    );
  } else {
    // A watch-only day, or the lesson just finished (it steps aside for what's next).
    lessonStep = (
      <>
        {!lessonData && <LessonVideo player={player} segment={segment} title={dayTitle} />}
        {lessonDone ? (
          <section className="card flex flex-col gap-4 border-gold-dark" data-testid="course-day-done">
            <p className="flex items-center gap-2 font-semibold text-text-primary">
              <CheckIcon className="h-5 w-5 text-correct" />
              Lesson done.
            </p>
            {segment.takeaway && <Takeaway text={segment.takeaway} />}
            {nextStep}
            {lessonData && (
              <button type="button" className="btn-ghost self-start" onClick={() => setReplay(true)} data-testid="course-replay">
                Replay the lesson
              </button>
            )}
          </section>
        ) : (
          <>
            {segment.takeaway && (
              <section className="card">
                <Takeaway text={segment.takeaway} />
              </section>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-primary"
                onClick={markDone}
                disabled={complete.isPending}
                data-testid="course-complete"
              >
                {complete.isPending ? 'Saving…' : 'Done watching'}
              </button>
              {completeError && <span className="text-sm text-incorrect">{completeError}</span>}
            </div>
          </>
        )}
      </>
    );
  }

  const dayHeading = (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-text-primary">
        Day {day} of {total}
      </span>
      <h2 className="heading-md" data-testid="course-day-title">
        {meta!.title}
      </h2>
    </div>
  );

  const viewsLabel = courseViewsLabel(course);

  const courseCards = (
    <>
      <section className="card flex flex-col gap-3">
        <span className="label">Lessons</span>
        <DayList course={course} statuses={statuses} current={day} isSupporter={supporter.isSupporter} />
      </section>
      <section className="card flex flex-col gap-2 text-sm text-text-primary">
        {isFocus ? (
          <>
            <p>You're following this course. Its next lesson is in today's plan on the dashboard.</p>
            <button
              type="button"
              className="btn-ghost self-start"
              onClick={() => setFocus.mutate(null)}
              disabled={setFocus.isPending}
              data-testid="course-unfocus"
            >
              Stop following
            </button>
          </>
        ) : (
          <>
            <p>Follow this course to put its next lesson in today's plan.</p>
            <button
              type="button"
              className="btn-outline self-start"
              onClick={() => setFocus.mutate(course.slug)}
              disabled={setFocus.isPending}
              data-testid="course-focus-button"
            >
              Follow this course
            </button>
          </>
        )}
      </section>
    </>
  );

  return (
    <div className={clsx('mx-auto flex flex-col gap-6', drilling ? 'max-w-6xl' : 'max-w-5xl')} data-testid="course-day">
      {/* While the lesson is on the board, its header row has the way back. */}
      {!drilling && <BackLink to="/courses" label="Courses" />}

      <header className="flex flex-col gap-2">
        <span className="label">{courseTopicLabel(course)}</span>
        <h1 className="heading-xl">{course.title}</h1>
        <p className="text-text-primary" data-testid="course-credit">
          Lessons by{' '}
          <a href={course.creator.channelUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            {course.creator.name}
          </a>{' '}
          on YouTube. Subscribe to their channel for the full videos.
        </p>
        {course.video && (
          <p className="text-text-primary" data-testid="course-video-proof">
            From the video <span className="font-semibold">{course.video.title}</span>
            {viewsLabel && (
              <>
                {' '}
                <span className="font-mono text-sm tabular-nums">({viewsLabel})</span>
              </>
            )}
            .
          </p>
        )}
      </header>

      {drilling ? (
        <>
          {/* The lesson takes the full width, the board beside its one panel;
              the lesson list moves under it. */}
          <div className="flex flex-col gap-4 min-w-0">
            {dayHeading}
            {lessonStep}
            {lessonDone && nextStep}
          </div>
          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">{courseCards}</div>
        </>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex flex-col gap-4 min-w-0">
            {dayHeading}
            {lessonStep}
          </div>
          <aside className="flex flex-col gap-4">{courseCards}</aside>
        </div>
      )}
    </div>
  );
}
