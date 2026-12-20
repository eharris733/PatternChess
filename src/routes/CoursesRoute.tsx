import { Link } from 'react-router-dom';
import { CourseCard } from '../components/courses/CourseCard';
import { CourseThumbnailSmall } from '../components/courses/CourseThumbnail';
import { StudyCard } from '../components/courses/StudyCard';
import { Skeleton } from '../components/Skeleton';
import { AVAILABLE_COURSES, COURSE_TYPE_HEADING, availableCourse } from '../lib/courses';
import { FREE_COURSE_DAYS, type Course } from '../lib/courseCatalog';
import { nextDay, type DayDone } from '../lib/coursePacing';
import { useCourseProgress, useCourseRecommendations } from '../hooks/useCourses';
import { useSupporter } from '../hooks/useSupporter';
import { useFeature } from '../hooks/useFeature';
import { useT } from '../i18n/useT';
import { LEARN_STUDIES } from '../learn/catalog';

/** The unfinished course with the latest finished lesson. */
function lastPlayedCourse(byCourse: ReadonlyMap<string, readonly DayDone[]> | undefined): Course | null {
  let best: { course: Course; at: string } | null = null;
  for (const course of AVAILABLE_COURSES) {
    const days = byCourse?.get(course.slug) ?? [];
    if (days.length === 0 || days.length >= course.days.length) continue;
    const at = days.reduce((m, d) => (d.localDate > m ? d.localDate : m), '');
    if (!best || at > best.at) best = { course, at };
  }
  return best?.course ?? null;
}

const TYPES: Course['topic']['type'][] = ['opening', 'motif', 'phase'];

/**
 * /courses: short video lessons from chess creators, each followed by the
 * mistakes from your own games on the same idea. "Recommended for you" ranks
 * the catalog by your games (src/lib/courseRecommend.ts). "Studies" lists the
 * Lichess studies (src/learn/catalog.ts), played at /courses/study/:slug.
 */
export function CoursesRoute() {
  const progress = useCourseProgress();
  const { recommendations, isPending: recPending } = useCourseRecommendations();
  const supporter = useSupporter();
  const t = useT();
  const studies = useFeature('studies') ? LEARN_STUDIES : [];

  const done = (slug: string) => progress.data?.byCourse.get(slug) ?? [];
  const focus = availableCourse(progress.data?.focus);
  // "Your course": the one in the plan, else the unfinished one played last.
  const current = focus ?? lastPlayedCourse(progress.data?.byCourse);

  if (AVAILABLE_COURSES.length === 0 && studies.length === 0) {
    return (
      <div className="max-w-3xl mx-auto flex flex-col gap-3">
        <h1 className="heading-xl">Courses</h1>
        <p className="text-text-primary">Courses are on their way. Check back soon.</p>
      </div>
    );
  }

  const currentNext = current ? nextDay(current.days.length, done(current.slug)) : null;

  return (
    <div className="max-w-5xl mx-auto flex flex-col gap-8" data-testid="courses-page">
      <header className="flex flex-col gap-2 max-w-3xl">
        <span className="label">Courses</span>
        <h1 className="heading-xl">Short lessons, matched to your games</h1>
        <p className="text-text-primary">
          Each course turns a chess creator's YouTube videos into short lessons. Watch or play through the lesson, then
          drill the mistakes from your own games on the same idea, so it lands where you actually lose points. The next
          lesson is ready as soon as you finish one.
        </p>
        {!supporter.isPending && !supporter.isSupporter && (
          <p className="text-sm text-text-primary">
            The first {FREE_COURSE_DAYS} lessons of every course are free. Supporters get the rest.{' '}
            <Link to="/supporter" className="underline">
              Become a supporter
            </Link>
          </p>
        )}
      </header>

      {current && (
        <section className="card flex flex-col gap-4 border-gold-dark sm:flex-row sm:items-center" data-testid="course-focus">
          <Link to={`/courses/${current.slug}`} className="sm:w-56 shrink-0" tabIndex={-1} aria-hidden>
            <CourseThumbnailSmall course={current} className="w-full" />
          </Link>
          <div className="flex flex-1 flex-col gap-3 min-w-0">
            <span className="label">Your course</span>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="heading-md">{current.title}</h2>
              <span className="font-mono text-xs tabular-nums text-text-primary">
                {Math.min(done(current.slug).length, current.days.length)}/{current.days.length} lessons
              </span>
            </div>
            <p className="text-sm text-text-primary">
              {currentNext == null
                ? 'You finished this course. Pick your next one below.'
                : `Next: day ${currentNext.day}, ${current.days[currentNext.day - 1].title}.`}
            </p>
            <div>
              <Link to={`/courses/${current.slug}`} className="btn-primary">
                {currentNext ? 'Continue' : 'Open course'}
              </Link>
            </div>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3" data-testid="course-recommendations">
        <h2 className="heading-md">Recommended for you</h2>
        {recPending || progress.isPending ? (
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : recommendations.length === 0 ? (
          <p className="text-text-primary">
            Once a few of your games are analyzed, we'll match courses to the openings you play and the mistakes that
            cost you. Until then, any course below is a good start.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {recommendations.map((r) => (
              <CourseCard
                key={r.course.slug}
                course={r.course}
                doneDays={done(r.course.slug).length}
                isFocus={focus?.slug === r.course.slug}
                reason={r.reason}
              />
            ))}
          </div>
        )}
      </section>

      {TYPES.map((type) => {
        const courses = AVAILABLE_COURSES.filter((c) => c.topic.type === type);
        if (courses.length === 0) return null;
        return (
          <section key={type} className="flex flex-col gap-3">
            <h2 className="heading-md">{COURSE_TYPE_HEADING[type]}</h2>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {courses.map((c) => (
                <CourseCard
                  key={c.slug}
                  course={c}
                  doneDays={done(c.slug).length}
                  isFocus={focus?.slug === c.slug}
                />
              ))}
            </div>
          </section>
        );
      })}

      {studies.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="course-studies">
          <h2 className="heading-md">{t('courses.study.section')}</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {studies.map((s) => (
              <StudyCard key={s.slug} study={s} />
            ))}
          </div>
        </section>
      )}

      <p className="text-xs text-text-primary">
        Every video lesson plays on the creator's own YouTube channel, embedded with credit. Follow them on YouTube for the
        full videos.
      </p>
    </div>
  );
}
