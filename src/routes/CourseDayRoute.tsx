import type { LearnStudy } from '../models/learn';
import { useLayoutEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { BackLink } from '../components/BackLink';
import { Skeleton } from '../components/Skeleton';
import { CheckIcon } from '../components/icons/CheckIcon';
import { CoinIcon } from '../components/icons/CoinIcon';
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
  useSaveLessonPlace,
  useFollowOnStart,
  useSetCourseFocus,
} from '../hooks/useCourses';
import { useSupporter } from '../hooks/useSupporter';
import { ApiError } from '../lib/api';
import { track } from '../lib/analytics';
import { reloadForVideoFrames } from '../lib/videoFrames';
import { ChevronIcon } from '../components/icons/ChevronIcon';
import { useT } from '../i18n/useT';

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
                <CoinIcon className="h-3.5 w-3.5 shrink-0" title="For Barons" />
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
  const t = useT();
  // Starting the lesson puts the course in the daily plan (unless it was taken out before).
  const follow = useFollowOnStart(course?.slug ?? null);
  // Under the board: the day's lessons stay folded until asked for.
  const [lessonsOpen, setLessonsOpen] = useState(false);
  // Replaying a finished lesson's drill.
  const [replay, setReplay] = useState(false);
  // The day whose "Lesson done" card is showing (the lesson itself counts at its last move).
  const [finishedView, setFinishedView] = useState<number | null>(null);

  const total = course?.days.length ?? 0;
  const done = (course && progress.data?.byCourse.get(course.slug)) || [];
  const statuses = dayStatuses(total, done);
  const day = Number(dayParam);
  const validDay = Number.isInteger(day) && day >= 1 && day <= total;
  const status: DayStatus = validDay ? statuses[day - 1] : 'locked';
  const place = useSaveLessonPlace(course?.slug ?? '', validDay && status === 'open');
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
  // A lesson opens at the place saved on the account, so wait for that rather
  // than a snapshot of it from last time.
  if (progress.isPending || (progress.isFetching && !progress.isFetchedAfterMount)) return <Skeleton className="h-96 w-full max-w-5xl mx-auto" />;
  if (!validDay) {
    const next = nextDay(total, done);
    return <Navigate to={`/courses/${course.slug}/${next?.day ?? total}`} replace />;
  }

  const isFocus = progress.data?.focus === course.slug;
  const lessonDone = status === 'done';
  const justFinished = lessonDone && finishedView === day;
  const finishedCourse = done.length >= total;
  const nextMeta = day < total ? course.days[day] : null;
  const dayTitle = `${course.title}, day ${day}: ${meta!.title}`;

  const showNext = () =>
    requestAnimationFrame(() =>
      document.querySelector('[data-testid=course-next-lesson]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  // The lesson counts at its last move: leaving before the button loses nothing.
  const saveDone = () => {
    follow();
    if (lessonDone || complete.isPending) return;
    place.drop();
    complete.mutate(
      { slug: course.slug, day, localDate: today },
      {
        onSuccess: () =>
          track('course_day_completed', { course_slug: course.slug, course_day: day, is_supporter_day: supporterDay }),
      },
    );
  };
  const finishLesson = () => {
    setReplay(false);
    setFinishedView(day);
    saveDone();
    showNext();
  };
  // Half done: go on from the last move found.
  const savedPlace = progress.data?.places?.get(course.slug);
  const resume = !lessonDone && savedPlace?.day === day ? savedPlace : undefined;
  const subscribe = {
    name: course.creator.name,
    url: `${course.creator.channelUrl.replace(/\/$/, '')}?sub_confirmation=1`,
    onClick: () => track('course_subscribe_clicked', { course_slug: course.slug, course_day: day }),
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

  // After a finished lesson: the next one, right away (and, on the "Lesson
  // done" card, the way to play it again beside it).
  const nextStep = (again?: React.ReactNode) => (
    <div className="flex flex-col gap-3" data-testid="course-next-lesson">
      <p className="font-semibold text-text-primary" data-testid={nextMeta ? undefined : 'course-finished'}>
        {nextMeta
          ? `Next, day ${day + 1}: ${nextMeta.title}`
          : finishedCourse
            ? 'Course finished. Well played.'
            : 'That was the last lesson.'}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {nextMeta ? (
          <Link to={`/courses/${course.slug}/${day + 1}`} className="btn-primary" onClick={() => setReplay(false)}>
            Next lesson
          </Link>
        ) : (
          <Link to="/courses" className="btn-primary">
            All courses
          </Link>
        )}
        {again}
      </div>
    </div>
  );

  const dayTitleHeading = (
    <h2 className="heading-md" data-testid="course-day-title">
      {meta!.title}
    </h2>
  );

  // The finished lesson's card carries the day and its title itself.
  let cardHasHeading = false;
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
          <CoinIcon className="h-4 w-4" />
          Day {day} onward is for Barons.
        </p>
        <p className="text-sm text-text-primary">
          Barons get every lesson in every course and train without a daily limit.
        </p>
        <div>
          <Link to="/supporter" className="btn-primary">
            Become a Baron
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
  } else if (lessonData && (replay || !justFinished)) {
    // A day with a lesson is always on the board, finished or not; only the
    // moment you finish it does the page step aside for "Lesson done".
    drilling = true;
    lessonStep = (
      <div className="flex flex-col gap-3" data-testid="course-lesson-drill">
        <LessonPlayer
          key={`${course.slug}-${day}-${replay ? 'replay' : 'first'}`}
          study={lessonData}
          // The lesson's [%ts] moments point into its own source video: share
          // the day's clip only when it is that video.
          video={lessonVideoId === segment.youtubeId ? player : undefined}
          videoTitle={dayTitle}
          finishLabel="Finish the lesson"
          onFinish={finishLesson}
          initialPlace={resume && !replay ? { chapter: resume.chapter, moves: resume.moves, found: resume.found, videoAt: resume.videoAt } : undefined}
          onPlace={
            replay
              ? undefined
              : (p) => {
                  if (p.found > 0) follow();
                  place.save({ day, ...p });
                }
          }
          onLastMove={saveDone}
          subscribe={subscribe}
          back={{ to: '/courses', label: 'Courses' }}
        />
        {completeError && <span className="text-sm text-incorrect">{completeError}</span>}
      </div>
    );
  } else {
    // A watch-only day, or the lesson just finished (it steps aside for what's next).
    cardHasHeading = lessonDone && !!lessonData;
    lessonStep = (
      <>
        {!lessonData && <LessonVideo player={player} segment={segment} title={dayTitle} />}
        {lessonDone ? (
          <section className="card flex flex-col gap-5" data-testid="course-day-done">
            <div className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
                <CheckIcon className="h-4 w-4 text-correct" />
                Day {day} of {total} done
              </p>
              {dayTitleHeading}
            </div>
            {segment.takeaway && <Takeaway text={segment.takeaway} />}
            {nextStep(
              lessonData && (
                <button type="button" className="btn-outline" onClick={() => setReplay(true)} data-testid="course-replay">
                  Replay the lesson
                </button>
              ),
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
                onClick={finishLesson}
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
      {dayTitleHeading}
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
            <p>This course is in your daily plan. One lesson a day.</p>
            <button
              type="button"
              className="btn-ghost self-start"
              onClick={() => setFocus.mutate(null)}
              disabled={setFocus.isPending}
              data-testid="course-unfocus"
            >
              Remove the course from my plan
            </button>
          </>
        ) : (
          <>
            <p>Put one lesson a day in your daily plan.</p>
            <button
              type="button"
              className="btn-outline self-start"
              onClick={() => setFocus.mutate(course.slug)}
              disabled={setFocus.isPending}
              data-testid="course-focus-button"
            >
              Add to my plan
            </button>
          </>
        )}
      </section>
    </>
  );

  // While the lesson is on the board, everything about the course is one
  // compact panel under it (2026-12-30): the day, the credit, the plan and the
  // folded lesson list, so nothing pushes the drill down or fills the page.
  const doneCount = done.length;
  const courseStrip = (
    <section className="panel panel-rows" data-testid="course-strip">
      <div className="flex flex-col gap-0.5 px-4 py-3">
        <span className="truncate text-sm font-semibold text-text-primary">
          {t('courseDay.dayOf', { day, total })} · {courseTopicLabel(course)}
        </span>
        <h2 className="heading-md truncate" data-testid="course-day-title">
          {meta!.title}
        </h2>
        <p className="truncate text-sm font-semibold text-text-primary">{course.title}</p>
        <p className="truncate text-sm text-text-primary" data-testid="course-credit">
          {t('courseDay.lessonsBy')}{' '}
          <a href={course.creator.channelUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            {course.creator.name}
          </a>
        </p>
      </div>
      <div className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2" data-testid="course-plan-row">
        <span className="min-w-0 flex-1 truncate font-semibold text-text-primary">
          {isFocus ? t('courseDay.inPlan') : t('courseDay.notInPlan')}
        </span>
        {isFocus ? (
          <button
            type="button"
            className="btn-ghost h-9 shrink-0 px-2 underline"
            onClick={() => setFocus.mutate(null)}
            disabled={setFocus.isPending}
            data-testid="course-unfocus"
          >
            {t('courseDay.removeFromPlan')}
          </button>
        ) : (
          <button
            type="button"
            className="btn-outline h-9 shrink-0 px-3 text-xs"
            onClick={() => setFocus.mutate(course.slug)}
            disabled={setFocus.isPending}
            data-testid="course-focus-button"
          >
            {t('courseDay.addToPlan')}
          </button>
        )}
      </div>
      <div>
        <button
          type="button"
          className="panel-row"
          aria-expanded={lessonsOpen}
          onClick={() => setLessonsOpen((o) => !o)}
          data-testid="course-lessons-toggle"
        >
          <span className="min-w-0 flex-1 truncate font-semibold">{t('courseDay.allLessons')}</span>
          <span className="shrink-0 font-mono text-xs font-bold tabular-nums">{t('courseDay.doneOf', { done: doneCount, total })}</span>
          <ChevronIcon className={clsx('h-4 w-4 shrink-0 transition-transform', lessonsOpen && 'rotate-90')} />
        </button>
        {lessonsOpen && (
          <div className="px-4 pb-3">
            <DayList course={course} statuses={statuses} current={day} isSupporter={supporter.isSupporter} />
          </div>
        )}
      </div>
    </section>
  );

  const about = (
    <header className="flex flex-col gap-2">
      <span className="label">{courseTopicLabel(course)}</span>
      <h1 className="heading-xl">{course.title}</h1>
      <p className="text-text-primary" data-testid="course-credit">
        Lessons by{' '}
        <a href={course.creator.channelUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
          {course.creator.name}
        </a>{' '}
        on YouTube.{' '}
        <a
          href={subscribe.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={subscribe.onClick}
          className="font-semibold underline"
          data-testid="course-subscribe"
        >
          Subscribe to {course.creator.name}
        </a>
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
  );

  return (
    <div className={clsx('mx-auto flex flex-col gap-6', drilling ? 'max-w-6xl !gap-5' : 'max-w-5xl')} data-testid="course-day">
      {/* While the lesson is on the board, its header row has the way back. */}
      {!drilling && <BackLink to="/courses" label="Courses" />}

      {!drilling && about}

      {drilling ? (
        <>
          {/* The lesson fills the screen; the course and its lessons are under it. */}
          <div className="flex min-w-0 flex-col gap-4">
            {lessonStep}
            {lessonDone && nextStep()}
          </div>
          {courseStrip}
        </>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex flex-col gap-4 min-w-0">
            {!cardHasHeading && dayHeading}
            {lessonStep}
          </div>
          <aside className="flex flex-col gap-4">{courseCards}</aside>
        </div>
      )}
    </div>
  );
}
