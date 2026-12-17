import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useBotProgress } from '../../hooks/useBotProgress';
import { useTrainableEndgameScenarios } from '../../hooks/useEndgameScenarios';
import type { DailyPlan } from '../../hooks/useDailyPlan';
import { nextOpponent } from '../../bots/pathways';
import { getReviewCandidate } from '../../services/db/reviews';
import { AVAILABLE_COURSES } from '../../lib/courses';
import { useT } from '../../i18n/useT';

interface Tile {
  id: string;
  title: string;
  body: string;
  action: string;
  go: () => void;
}

/**
 * What isn't in today's plan, offered once it's done (2026-12-16 review,
 * items 4 and 10; replaces "Practice ahead"): the next bot on the Play
 * ladder, the course you follow (or the course list), a game to review, your
 * openings and your endgames. At most four tiles.
 */
export function ExploreTiles({ plan }: { plan: DailyPlan }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const bots = useBotProgress();
  const scenarios = useTrainableEndgameScenarios();
  const review = useQuery({
    queryKey: ['reviews', 'candidate', profile?.id],
    queryFn: getReviewCandidate,
    enabled: !!profile,
    staleTime: 60_000,
  });
  const villain = nextOpponent(new Set(bots.data?.beaten ?? []));

  const tiles: Tile[] = [];
  tiles.push({
    id: 'play',
    title: t('nav.play'),
    body: villain ? t('explore.play.next', { name: villain.name }) : t('explore.play.body'),
    action: t('explore.play.action'),
    go: () => navigate('/play'),
  });
  if (plan.lessonCourse && plan.lessonNext && plan.lessonNextOpen) {
    tiles.push({
      id: 'course',
      title: t('nav.courses'),
      body: t('explore.course.open', { course: plan.lessonCourse.title, day: plan.lessonNext.day }),
      action: t('explore.course.action'),
      go: () => plan.lessonTarget && navigate(plan.lessonTarget),
    });
  } else if (AVAILABLE_COURSES.length > 0) {
    tiles.push({
      id: 'course',
      title: t('nav.courses'),
      body: t('explore.course.body'),
      action: t('explore.course.browse'),
      go: () => navigate('/courses'),
    });
  }
  if (review.data) {
    const gameId = review.data.game_id;
    tiles.push({
      id: 'review',
      title: t('explore.review.title'),
      body: t('plan.review.vs', { name: review.data.opponent }),
      action: t('vault.games.review'),
      go: () => navigate(`/review/${gameId}`),
    });
  }
  const endgames = scenarios.data?.length ?? 0;
  if (endgames > 0) {
    tiles.push({
      id: 'endgames',
      title: t('nav.endgames'),
      body: t('explore.endgames.body', { count: endgames }),
      action: t('explore.endgames.action'),
      go: () => navigate('/endgames'),
    });
  }
  if (!plan.openingsIdle) {
    tiles.push({
      id: 'openings',
      title: t('nav.openings'),
      body: t('explore.openings.body'),
      action: t('explore.openings.action'),
      go: () => navigate('/openings'),
    });
  }

  return (
    <section className="flex flex-col gap-3" data-testid="explore">
      <h2 className="heading-md">{t('explore.title')}</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {tiles.slice(0, 4).map((tile) => (
          <div key={tile.id} className="card flex flex-col items-start gap-2 p-4" data-testid={`explore-${tile.id}`}>
            <span className="label">{tile.title}</span>
            <span className="text-sm text-text-primary">{tile.body}</span>
            <button type="button" className="btn-outline h-9 px-4 text-xs mt-auto" onClick={tile.go}>
              {tile.action}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
