import { useEffect } from 'react';
import { track } from '../lib/analytics';
import { planOrder, stepRemoved, type PlanStepId } from '../lib/planPrefs';
import { useAuth } from '../auth/useAuth';
import { useDrillsToday } from './useTrainingActivity';
import { useDueCount } from './useDueCount';
import { usePracticeEndgames, useTrainableEndgameScenarios } from './useEndgameScenarios';
import { useDrillsOfKind } from './useDrillsOfKind';
import { useUpcomingBlunders } from './useUpcomingBlunders';
import { useGamesPlayedToday } from './useGamesPlayedToday';
import { useCourseProgress } from './useCourseProgress';
import { useSupporter } from './useSupporter';
import { useOpeningFocus } from './useOpeningFocus';
import { planOpeningDrills } from '../lib/openingFocus';
import { isScenarioDue } from '../models/endgameScenario';
import { DEFAULT_DAILY_GOALS, effectiveGoals, openingsPerDay, playoutsPerDay } from '../lib/dailyGoal';
import { availableCourse } from '../lib/courses';
import { isSupporterDay } from '../lib/courseCatalog';
import { completedOn, nextDay } from '../lib/coursePacing';
import { detectTimezone, localDate } from '../services/streakService';
import type { PlatformId } from '../components/icons/PlatformLogos';

export type { PlanStepId };

export interface PlayTarget {
  platform: PlatformId;
  href: string;
}

/**
 * Where the Play step sends you: every platform you sync from (Lichess, then
 * Chess.com). A player with both linked gets both, since either one counts.
 */
export function playTargets(lichess: string | null, chesscom: string | null): PlayTarget[] {
  const targets: PlayTarget[] = [];
  if (lichess) targets.push({ platform: 'lichess', href: 'https://lichess.org/' });
  if (chesscom) targets.push({ platform: 'chesscom', href: 'https://www.chess.com/play/online' });
  return targets;
}

/**
 * Once today's plan is done it stays done for the day (a finished goal never
 * un-ticks because a drill was retired). Saving "Change my plan" clears it:
 * changes count from today. Per browser, keyed by user and local date.
 */
const DONE_LATCH = 'pc:plan-done-on:';

function readDoneLatch(uid: string | undefined): string | null {
  if (!uid) return null;
  try {
    return window.localStorage.getItem(DONE_LATCH + uid);
  } catch {
    return null;
  }
}

export function clearPlanDone(uid: string): void {
  try {
    window.localStorage.removeItem(DONE_LATCH + uid);
  } catch {
    /* private mode */
  }
}

function writeDoneLatch(uid: string, today: string): void {
  try {
    window.localStorage.setItem(DONE_LATCH + uid, today);
  } catch {
    /* private mode */
  }
}

/**
 * Today's plan, computed once: every step's progress and whether the whole
 * plan is done. The dashboard's `DailyHabitCard` renders it and the training
 * summary reads `allDone` / `nextStep` from it, so "Today's plan: done" there
 * always agrees with the checklist.
 *
 * A step with no material at all (no positions yet, no opening drills, no
 * endgame scenarios) is idle: it never blocks the plan. The steps, their order
 * and their size are the player's own (src/lib/planPrefs.ts), and every one,
 * Play included, can be done at any time (2026-12-19).
 */
export function useDailyPlan() {
  const { profile } = useAuth();
  const drillsQuery = useDrillsToday();
  // Count only: the full due list (solution lines, drill data) isn't needed here.
  const dueQuery = useDueCount({ excludeKind: 'opening' });
  const dueCount = dueQuery.data ?? 0;
  // Same params as /training's main "Practice ahead", so the cache is shared.
  const upcomingQuery = useUpcomingBlunders(
    { excludeKind: 'opening' },
    { enabled: dueQuery.isSuccess && dueCount === 0 },
  );
  const scenariosQuery = useTrainableEndgameScenarios();
  const practiceQuery = usePracticeEndgames();
  const openingDrillsQuery = useDrillsOfKind('opening');
  const openingFocus = useOpeningFocus().focus;
  const gamesTodayQuery = useGamesPlayedToday();
  // Never fetched in builds without courses (production until creators agree).
  const courseProgressQuery = useCourseProgress();
  const supporter = useSupporter();

  // A lapsed supporter's goal past 20 reads as its free cap (dailyGoal.ts).
  const storedGoals = profile?.dailyGoals ?? DEFAULT_DAILY_GOALS;
  const goals = supporter.isPending ? storedGoals : effectiveGoals(storedGoals, supporter.isSupporter);
  const play = playTargets(profile?.lichessUsername ?? null, profile?.chesscomUsername ?? null);
  // Play happens in the app too (the bot ladder, /play), so the step shows
  // for everyone with a games goal; bot games count like synced ones.
  const prefs = profile?.planPrefs ?? null;
  const order = planOrder(prefs, profile?.onboardingAnswers?.focus);
  const showPlay = goals.gamesPerDay > 0 && !stepRemoved(prefs, 'play');

  const tz = profile?.timezone ?? detectTimezone();
  const today = localDate(tz);

  // --- Train ---------------------------------------------------------------
  const drillsPending = drillsQuery.isPending;
  /** Today's count actually loaded (not pending, not failed). */
  const drillsLoaded = drillsQuery.isSuccess;
  const drillsToday = drillsQuery.data ?? 0;
  const upcomingCount = upcomingQuery.data?.length ?? 0;
  const trainPending = dueQuery.isPending || (dueCount === 0 && upcomingQuery.isPending);
  // Openings have their own step; the train step's "due" excludes them.
  // Nothing due and nothing coming up: no positions at all yet, so the step
  // can't be finished today and must not hold Play back.
  const trainIdle = !trainPending && dueCount === 0 && upcomingCount === 0;
  const trainDone = drillsToday >= goals.positionsPerDay;
  const practiceNext = dueCount === 0 && upcomingCount > 0;

  // --- Openings ------------------------------------------------------------
  // Opening drills done today vs the daily ask (capped by the drills you
  // have). Practice ahead keeps the step doable when nothing is due.
  const openingsPending = openingDrillsQuery.isPending;
  const openingsLoaded = openingDrillsQuery.isSuccess;
  const allOpeningDrills = [...(openingDrillsQuery.data?.values() ?? [])].filter((b) => b.kind === 'opening');
  const reviewedToday = (b: { lastDrilledAt: Date | null }) => !!b.lastDrilledAt && localDate(tz, b.lastDrilledAt) === today;
  // Every opening reviewed today, left-out ones included: the free daily limit counts these.
  const openingsReviewedToday = allOpeningDrills.filter(reviewedToday).length;
  // The step itself never counts or offers an opening left out of the plan
  // (/openings "Leave out of plan", src/lib/openingFocus.ts).
  const openingDrills = planOpeningDrills(allOpeningDrills, openingFocus);
  const openingsToday = openingDrills.filter(reviewedToday).length;
  const now = Date.now();
  // Same rule as the due queue: next_drill_at <= now (retired rows are
  // already excluded by useDrillsOfKind).
  const openingsDue = openingDrills.filter((b) => b.nextDrillAt && b.nextDrillAt.getTime() <= now).length;
  const openingsGoal = Math.min(openingsPerDay(goals), openingDrills.length);
  const openingsIdle = !openingsPending && openingDrills.length === 0;
  const openingsDone = openingsToday >= openingsGoal;

  // --- Endgames ------------------------------------------------------------
  // Practice endgames count like the player's own, so this goal is doable from
  // the first day; only the ones already started can be due.
  const scenariosPending = scenariosQuery.isPending || practiceQuery.isPending;
  const practice = practiceQuery.data ?? [];
  const scenarios = [...(scenariosQuery.data ?? []), ...practice];
  const playoutsToday = scenarios.filter((s) => s.lastPlayedAt && localDate(tz, s.lastPlayedAt) === today).length;
  const playoutsDue = scenarios.filter((s) => (!s.practice || s.nextDrillAt) && isScenarioDue(s)).length;
  const endgamesGoal = Math.min(playoutsPerDay(goals), scenarios.length);
  const endgamesIdle = !scenariosPending && scenarios.length === 0;
  const endgamesDone = playoutsToday >= endgamesGoal;

  // --- Today's lesson (a course the player added; before Play) -----------
  const lessonPending = courseProgressQuery.isLoading;
  const lessonCourse = availableCourse(courseProgressQuery.data?.focus);
  const lessonDays = (lessonCourse && courseProgressQuery.data?.byCourse.get(lessonCourse.slug)) || [];
  const lessonDoneToday = completedOn(lessonDays, today);
  const lessonNext = lessonCourse ? nextDay(lessonCourse.days.length, lessonDays) : null;
  // A supporter-only next lesson stays off the plan for free players (the course page explains).
  const lessonNextOpen =
    lessonNext?.status === 'open' && !(isSupporterDay(lessonNext.day) && !supporter.isSupporter);
  const showLesson = !!lessonCourse && (lessonDoneToday || lessonNextOpen);
  // Left halfway: the row says how far you are.
  const savedPlace = lessonCourse ? courseProgressQuery.data?.places?.get(lessonCourse.slug) : undefined;
  const lessonPlace = savedPlace && savedPlace.day === lessonNext?.day && savedPlace.found > 0 ? savedPlace : null;
  const lastDoneDay = lessonDays.reduce((m, d) => Math.max(m, d.day), 0);
  const lessonTarget = lessonCourse
    ? `/courses/${lessonCourse.slug}/${lessonNextOpen && lessonNext ? lessonNext.day : Math.max(1, lastDoneDay)}`
    : null;

  // --- Play ----------------------------------------------------------------
  const gamesToday = gamesTodayQuery.data ?? 0;
  const gamesPending = showPlay && gamesTodayQuery.isPending;
  const playDone = gamesToday >= goals.gamesPerDay;
  const restPending = trainPending || openingsPending || scenariosPending || lessonPending;

  // The plan's goals as the player ordered them, and the counted ones (a goal
  // with no material yet is idle: shown, never counted).
  const shown = order.filter((id) => (id === 'lesson' ? showLesson : id === 'play' ? showPlay : true));
  const stepState: Record<PlanStepId, { done: boolean; idle: boolean }> = {
    train: { done: trainDone, idle: trainIdle && !trainDone },
    openings: { done: openingsDone, idle: openingsIdle },
    endgames: { done: endgamesDone, idle: endgamesIdle },
    lesson: { done: lessonDoneToday, idle: false },
    play: { done: playDone, idle: false },
  };
  const counted: { id: PlanStepId; done: boolean }[] = shown
    .filter((id) => !stepState[id].idle)
    .map((id) => ({ id, done: stepState[id].done }));
  /** Anything the verdict depends on is still loading. */
  const pending = drillsPending || restPending || gamesPending;
  const computedDone = !pending && counted.length > 0 && counted.every((s) => s.done);
  const latched = !pending && readDoneLatch(profile?.id) === today;
  if (latched) for (const s of counted) s.done = true;
  useEffect(() => {
    if (!computedDone || !profile?.id) return;
    // First time today: the retention KPI "finished the daily plan" (once per day,
    // whichever mount sees it first; the latch is written synchronously).
    if (readDoneLatch(profile.id) !== today) track('daily_plan_completed', { steps: counted.length });
    writeDoneLatch(profile.id, today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computedDone, profile?.id, today]);
  const stepsTotal = counted.length;
  const stepsDone = counted.filter((s) => s.done).length;
  const allDone = computedDone || latched;
  /** The first unfinished step in plan order (null while loading or when all are done). */
  const nextStep: PlanStepId | null = pending ? null : (counted.find((s) => !s.done)?.id ?? null);
  /** Every unfinished counted step, in plan order (a plan run skips one it just finished). */
  const unfinished: PlanStepId[] = counted.filter((s) => !s.done).map((s) => s.id);

  return {
    goals,
    today,
    tz,
    play,
    showPlay,
    // Train
    drillsPending,
    drillsLoaded,
    drillsToday,
    dueCount,
    upcomingCount,
    trainPending,
    trainIdle,
    trainDone,
    practiceNext,
    // Openings
    openingsPending,
    openingsLoaded,
    openingsToday,
    openingsReviewedToday,
    openingsDue,
    openingsGoal,
    openingsIdle,
    openingsDone,
    // Endgames
    scenariosPending,
    playoutsToday,
    playoutsDue,
    endgamesGoal,
    endgamesIdle,
    endgamesDone,
    // Lesson
    lessonPending,
    lessonCourse,
    lessonDoneToday,
    lessonNext,
    lessonNextOpen,
    lessonPlace,
    showLesson,
    lessonTarget,
    // Play
    gamesToday,
    gamesTodayPending: gamesTodayQuery.isPending,
    // Summary
    /** Every goal on the card, in the player's order (idle ones included). */
    shown,
    restPending,
    stepsDone,
    stepsTotal,
    pending,
    allDone,
    nextStep,
    unfinished,
    /** The counted steps in plan order, each with its done flag (the hand-off checklist). */
    steps: counted,
    /** Showing saved counts while a fresh read runs (the plan's "Updating…" line). */
    refreshing:
      !pending &&
      [drillsQuery, dueQuery, scenariosQuery, practiceQuery, openingDrillsQuery, gamesTodayQuery].some((q) => q.isFetching),
  };
}

export type DailyPlan = ReturnType<typeof useDailyPlan>;
