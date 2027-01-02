import type { ReactNode } from 'react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useBotProgress } from '../../hooks/useBotProgress';
import { usePracticeEndgames, useTrainableEndgameScenarios } from '../../hooks/useEndgameScenarios';
import { useOpeningDeviations } from '../../hooks/useOpeningDeviations';
import { useMotifInsight } from '../../hooks/useInsights';
import { useQuotaGuard } from '../../hooks/useDailyQuota';
import type { DailyPlan } from '../../hooks/useDailyPlan';
import { nextOpponent } from '../../bots/pathways';
import { MOTIF_LABEL, type Motif } from '../../chess/motifs';
import { headlineOpening, trainableLeaks } from '../../chess/openingDeviation';
import { groupByTheme, isNamedTheme } from '../../lib/endgameThemes';
import { openingKey } from '../../lib/openingFocus';
import { getReviewCandidate } from '../../services/db/reviews';
import { availableCourse, courseThumbnailVideo } from '../../lib/courses';
import type { Course } from '../../lib/courseCatalog';
import { useCourseProgress, useCourseRecommendations } from '../../hooks/useCourses';
import { useT } from '../../i18n/useT';
import { MiniBoard } from '../MiniBoard';
import { Skeleton } from '../Skeleton';
import { OpeningBoard } from '../openings/OpeningCard';
import { VideoStill } from '../courses/CourseThumbnail';
import { themeName } from '../endgame/EndgameThemes';
import { ChevronIcon } from '../icons/ChevronIcon';
import { StoryPortrait, type StoryPortraitId } from '../story/StoryPortrait';
import { GOLD_RATES } from '../../lib/gold';
import { isAccountDay0 } from '../../lib/dailyLimit';
import { localDate } from '../../services/streakService';
import { TrainIcon } from '../icons/TrainIcon';
import { BishopmanIcon } from '../icons/BishopmanIcon';
import { VaultIcon } from '../icons/VaultIcon';
import { CourseIcon } from '../icons/CourseIcon';

interface Item {
  id: string;
  picture: ReactNode;
  title: string;
  why: string;
  go: () => void;
}

/** Tagged blunders a motif needs before it's called a weakness. */
const MIN_MOTIF = 3;
const PICTURE = 'h-14 w-14 shrink-0 border-2 border-text-primary';

function IconPicture({ children }: { children: ReactNode }) {
  return <span className={`${PICTURE} flex items-center justify-center bg-surface`}>{children}</span>;
}

/**
 * What to work on next, read off the player's own games (2026-12-19): the
 * tactic that gets them most, the opening that cost the most games, the kind
 * of ending that got away, then a lesson, a game to review and the next bot.
 * Beside the plan on the dashboard, and at the end of a finished plan.
 */
export function Recommended({ plan, limit = 4 }: { plan: DailyPlan; limit?: number }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile, user } = useAuth();
  const { guard } = useQuotaGuard();
  const dayZero = isAccountDay0(user?.createdAt, plan.tz, plan.today, localDate);
  const motifs = useMotifInsight();
  const openings = useOpeningDeviations();
  const scenarios = useTrainableEndgameScenarios();
  const practice = usePracticeEndgames();
  const bots = useBotProgress();
  const courses = useCourseRecommendations();
  const courseProgress = useCourseProgress();
  const review = useQuery({
    queryKey: ['reviews', 'candidate', profile?.id],
    queryFn: getReviewCandidate,
    enabled: !!profile,
    staleTime: 60_000,
  });

  const items: Item[] = [];
  const motif = (Object.entries(motifs.data?.counts ?? {}) as Array<[Motif, number]>)
    // A "defensive mistake" is everything without a clearer name: nothing to work on there.
    .filter(([m, n]) => m in MOTIF_LABEL && m !== 'defensiveMistake' && n >= MIN_MOTIF)
    .sort((a, b) => b[1] - a[1])[0];
  if (motif) {
    items.push({
      id: 'motif',
      picture: <IconPicture><TrainIcon className="h-7 w-7" /></IconPicture>,
      title: t.label('motif', motif[0], MOTIF_LABEL[motif[0]]),
      why: t('rec.motif.why', { count: motif[1] }),
      go: () => guard('positions') && navigate('/training', { state: { motifFilter: motif[0] } }),
    });
  }
  const opening = headlineOpening(openings.data ?? []);
  const toFix = opening ? trainableLeaks(opening).length : 0;
  if (opening && toFix > 0) {
    items.push({
      id: 'opening',
      picture: <OpeningBoard family={opening.family} color={opening.color} className={PICTURE} />,
      title: opening.family,
      why: t('openings.list.toFix', { count: toFix }),
      go: () => navigate(`/openings?opening=${encodeURIComponent(openingKey(opening.family, opening.color))}`),
    });
  }
  // An ending with a lesson behind it teaches more than a loose group does.
  const endings = groupByTheme(scenarios.data ?? [], practice.data ?? []).filter((e) => e.own.length > 0);
  const ending = endings.find((e) => isNamedTheme(e.theme)) ?? endings[0];
  if (ending) {
    const pic = ending.practice[0] ?? ending.own[0];
    items.push({
      id: 'endgame',
      picture: <MiniBoard fen={pic.startFen} orientation={pic.userColor} className={PICTURE} />,
      title: themeName(ending.theme, t),
      why: t('eg.theme.own', { count: ending.own.length }),
      go: () => navigate(`/endgames?theme=${ending.theme}`),
    });
  }
  // A course: the lesson left halfway, else the next one of the course you
  // follow (unless it's a step of the plan), else the best match for your games.
  const showCourse = (course: Course, day: number, why: string, first = false) => {
    const video = courseThumbnailVideo(course);
    const item: Item = {
      id: 'course',
      picture: video ? <VideoStill videoId={video} className={clsx(PICTURE, '!aspect-square')} /> : <IconPicture><CourseIcon className="h-7 w-7" /></IconPicture>,
      title: course.title,
      why,
      go: () => navigate(`/courses/${course.slug}/${day}`),
    };
    if (first) items.unshift(item);
    else items.push(item);
  };
  const inPlan = plan.showLesson ? plan.lessonCourse?.slug : null;
  const started = [...(courseProgress.data?.places ?? [])]
    .map(([slug, place]) => ({ course: availableCourse(slug), place }))
    .find(({ course, place }) => course && course.slug !== inPlan && place.found > 0);
  if (started?.course) {
    const { day, found, total } = started.place;
    showCourse(started.course, day, t('plan.lesson.moves', { found, total }), true);
  } else if (plan.lessonCourse && plan.lessonNext && plan.lessonNextOpen && !plan.showLesson) {
    showCourse(plan.lessonCourse, plan.lessonNext.day, t('explore.course.open', { day: plan.lessonNext.day }));
  } else if (!plan.lessonCourse && courses.recommendations.length > 0) {
    const { course } = courses.recommendations[0];
    showCourse(course, 1, t('rec.course.why', { name: course.creator.name }));
  }
  if (review.data) {
    const gameId = review.data.game_id;
    items.push({
      id: 'review',
      picture: <IconPicture><VaultIcon className="h-7 w-7" /></IconPicture>,
      title: dayZero ? t('rec.review.last') : t('explore.review.title'),
      why: t('plan.review.vs', { name: review.data.opponent }),
      go: () => navigate(`/review/${gameId}`),
    });
  }
  const beaten = bots.data?.beaten ?? [];
  const villain = nextOpponent(new Set(beaten));
  // Returners played a bot (46% against 7%) and reviewed a game (22% against
  // 2%) on day 0 far more than the rest (2026-12-30 audit, rows 3.3 and 3.4):
  // before a first bot win, the first villain and its gold come first, and on
  // an account's first day the last game's review comes right after.
  const firstBot = bots.data && beaten.length === 0 && villain ? villain : null;
  const playItem: Item = firstBot
    ? {
        id: 'play',
        picture: <StoryPortrait id={firstBot.id as StoryPortraitId} expr="smug" className={clsx(PICTURE, 'bg-surface')} title={firstBot.name} />,
        title: t('rec.play.first', { name: firstBot.name }),
        why: t('rec.play.firstWhy', { count: GOLD_RATES.bot_win }),
        go: () => navigate(`/play/${firstBot.id}`),
      }
    : {
        id: 'play',
        picture: <IconPicture><BishopmanIcon className="h-7 w-7" /></IconPicture>,
        title: t('nav.play'),
        why: villain ? t('explore.play.next', { name: villain.name }) : t('explore.play.body'),
        go: () => navigate('/play'),
      };
  if (firstBot) items.unshift(playItem);
  else items.push(playItem);
  if (dayZero) {
    const at = items.findIndex((i) => i.id === 'review');
    if (at > 0) items.splice(firstBot ? 1 : 0, 0, ...items.splice(at, 1));
  }

  // Hold the list until the first three are known, so rows never jump.
  const pending = motifs.isLoading || openings.isLoading || scenarios.isLoading || practice.isLoading;

  return (
    <section className="flex flex-col gap-3" data-testid="recommended">
      <h2 className="heading-md">{t('rec.title')}</h2>
      <ul className="flex flex-col gap-2">
        {pending
          ? Array.from({ length: limit }, (_, i) => <Skeleton key={i} className="h-[4.75rem] w-full" />)
          : items.slice(0, limit).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="card !p-2 flex w-full items-center gap-3 text-left transition-colors hover:bg-accent/10"
                  onClick={item.go}
                  data-testid={`recommended-${item.id}`}
                >
                  {item.picture}
                  <span className="flex min-w-0 flex-1 flex-col text-sm text-text-primary">
                    <span className="truncate text-base font-bold leading-tight">{item.title}</span>
                    <span className="truncate">{item.why}</span>
                  </span>
                  <ChevronIcon className="h-5 w-5 shrink-0" />
                </button>
              </li>
            ))}
      </ul>
    </section>
  );
}
