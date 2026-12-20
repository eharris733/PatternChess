import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DailyPlan } from '../../hooks/useDailyPlan';
import { useCourseProgress, useCourseRecommendations } from '../../hooks/useCourses';
import { useEventsRegion } from '../../hooks/useEventsRegion';
import { useUpcomingEvents } from '../../hooks/useUpcomingEvents';
import { availableCourse, AVAILABLE_COURSES } from '../../lib/courses';
import { regionHasListings } from '../../lib/eventRegions';
import { useT } from '../../i18n/useT';
import { CalendarIcon } from '../icons/CalendarIcon';
import { CourseIcon } from '../icons/CourseIcon';
import { EndgameIcon } from '../icons/EndgameIcon';
import { TrophyIcon } from '../icons/TrophyIcon';
import { formatDateRange, nextMeetings, UpcomingEventsCard } from '../insights/UpcomingEventsCard';
import { LinkRow, OpenRow } from './OpenRow';

/**
 * "Explore" (2026-12-19, the "Rows" dashboard): the parts of the app a player
 * may not have found yet, as plain rows. Tournaments opens in place, with the
 * place picker; the rest are links.
 */
export function Explore({ plan }: { plan: DailyPlan }) {
  const t = useT();
  const navigate = useNavigate();
  const [events, setEvents] = useState(false);
  const { recommendations } = useCourseRecommendations();
  const progress = useCourseProgress();
  const where = useEventsRegion();
  const listed = regionHasListings(where.region);
  const upcoming = useUpcomingEvents(where.region);

  // The lesson left halfway, else the followed course's next one, else the best match.
  const started = [...(progress.data?.places ?? [])]
    .map(([slug, place]) => ({ course: availableCourse(slug), day: place.day, found: place.found }))
    .find((x) => x.course && x.found > 0);
  const pick = started?.course
    ? { course: started.course, day: started.day }
    : plan.lessonCourse && plan.lessonNext && plan.lessonNextOpen
      ? { course: plan.lessonCourse, day: plan.lessonNext.day }
      : !plan.lessonCourse && recommendations.length > 0
        ? { course: recommendations[0].course, day: 1 }
        : null;

  // The nearest day's meeting, one with a town if there is one.
  const meetings = upcoming.data ? nextMeetings(upcoming.data) : [];
  const next = meetings.find((m) => m.event.clubCity && m.next.date === meetings[0].next.date) ?? meetings[0];
  // Quiet until the events service answers, and when it can't be reached.
  const showEvents = !where.resolving && (!listed || !!upcoming.data);

  return (
    <section className="flex flex-col gap-2" data-testid="explore">
      <h2 className="heading-md">{t('explore.title')}</h2>
      <ul className="panel panel-rows">
        {AVAILABLE_COURSES.length > 0 && (
          <LinkRow
            id="courses"
            icon={<CourseIcon />}
            title={t('nav.courses')}
            fact={pick && t('explore.courses.fact', { course: pick.course.title, day: pick.day })}
            onClick={() => navigate(pick ? `/courses/${pick.course.slug}/${pick.day}` : '/courses')}
          />
        )}
        <LinkRow
          id="endings"
          icon={<EndgameIcon />}
          title={t('explore.endings')}
          fact={t('explore.endings.fact')}
          onClick={() => navigate('/endgames?theme=lucena')}
        />
        <LinkRow id="leaderboards" icon={<TrophyIcon />} title={t('nav.leaderboards')} onClick={() => navigate('/leaderboards')} />
        {showEvents && (
          <OpenRow
            id="tournaments"
            icon={<CalendarIcon />}
            title={t('explore.events')}
            fact={next && [next.event.clubCity, formatDateRange(next.next.date, next.next.endDate)].filter(Boolean).join(', ')}
            open={events}
            onToggle={() => setEvents((v) => !v)}
          >
            <UpcomingEventsCard />
          </OpenRow>
        )}
      </ul>
    </section>
  );
}
