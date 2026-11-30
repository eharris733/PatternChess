import type { DailyPlan, PlanStepId } from '../../hooks/useDailyPlan';
import type { TrainingFocus } from '../../routes/training/trainingFocus';
import type { QuotaKind } from '../../lib/dailyLimit';
import type { Translator } from '../../i18n/useT';

/**
 * The plan run: "Start today's plan" walks every step in order (Train →
 * Openings → Endgames → Play) without a trip back to the dashboard. Each
 * training session in a run stops at what its step still needs today, then a
 * short interstitial moves on to the next step (PlanInterstitial).
 */

/** The daily limit a step draws on (free players), if any. */
export function quotaKindForStep(step: PlanStepId): QuotaKind | null {
  if (step === 'train') return 'positions';
  if (step === 'openings') return 'openings';
  if (step === 'endgames') return 'endgames';
  return null;
}

/** The /training focus that runs a Train or Openings step inside a plan run. */
export function planStepFocus(step: 'train' | 'openings', plan: DailyPlan): TrainingFocus {
  if (step === 'train') return { planRun: true, ...(plan.practiceNext ? { practiceAhead: true } : {}) };
  return {
    planRun: true,
    kindFilter: 'opening',
    returnTo: '/openings',
    ...(plan.openingsDue > 0 ? {} : { practiceAhead: true }),
  };
}

/**
 * The first unfinished step other than `finished`, in plan order: what a run
 * moves on to before the plan's counts have caught up with the step just done.
 */
export function nextStepAfter(
  plan: Pick<
    DailyPlan,
    | 'showLesson'
    | 'lessonDoneToday'
    | 'trainDone'
    | 'trainIdle'
    | 'openingsDone'
    | 'openingsIdle'
    | 'endgamesDone'
    | 'endgamesIdle'
    | 'showPlay'
    | 'gamesToday'
    | 'goals'
  >,
  finished: PlanStepId,
): PlanStepId | null {
  const open: [PlanStepId, boolean][] = [
    ['lesson', plan.showLesson && !plan.lessonDoneToday],
    ['train', !plan.trainDone && !plan.trainIdle],
    ['openings', !plan.openingsDone && !plan.openingsIdle],
    ['endgames', !plan.endgamesDone && !plan.endgamesIdle],
    ['play', plan.showPlay && plan.gamesToday < plan.goals.gamesPerDay],
  ];
  return open.find(([id, isOpen]) => isOpen && id !== finished)?.[0] ?? null;
}

/** Where the plan's Play step goes: the bot ladder (the next villain is highlighted). */
export const PLAN_PLAY_PATH = '/play';

/** The endgames page in plan-run mode. */
export const PLAN_ENDGAMES_PATH = '/endgames?plan=1';

/**
 * Session caps for a plan-run session: what its step still needs today.
 * A Train session never hands out opening drills (they have their own step);
 * an Openings session only has opening drills anyway. Null = no plan cap.
 */
export function planRunCaps(
  focus: TrainingFocus,
  plan: Pick<DailyPlan, 'goals' | 'drillsToday' | 'openingsGoal' | 'openingsToday'>,
): { positions: number | null; openings: number | null } {
  if (!focus.planRun) return { positions: null, openings: null };
  if (focus.kindFilter === 'opening') {
    return { positions: null, openings: Math.max(0, plan.openingsGoal - plan.openingsToday) };
  }
  return { positions: Math.max(0, plan.goals.positionsPerDay - plan.drillsToday), openings: 0 };
}

/** The tighter of two optional caps (null = unlimited). */
export function minCap(a: number | null, b: number | null): number | null {
  if (a == null) return b;
  if (b == null) return a;
  return Math.min(a, b);
}

/** A step's title and its button label (the "Next in today's plan" nudge and the interstitial). */
export function nextStepCopy(step: PlanStepId, plan: DailyPlan, t: Translator): { title: string; action: string } {
  switch (step) {
    case 'lesson':
      return { title: t('plan.lesson.title'), action: t('plan.lesson.start') };
    case 'train':
      return {
        title: t('plan.train.title', { count: plan.goals.positionsPerDay }),
        action: plan.practiceNext ? t('plan.practiceAhead') : t('common.train'),
      };
    case 'openings':
      return {
        title: t('plan.openings.title', { count: plan.openingsGoal }),
        action: plan.openingsDue > 0 ? t('common.review') : t('plan.practice'),
      };
    case 'endgames':
      return { title: t('plan.endgames.title', { count: plan.endgamesGoal }), action: t('common.play') };
    case 'play':
      return { title: t('plan.play.title', { count: plan.goals.gamesPerDay }), action: t('common.play') };
  }
}

/** The headline for a finished step ("10 positions done"). */
export function stepDoneLine(step: PlanStepId, plan: DailyPlan, t: Translator): string {
  switch (step) {
    case 'train':
      return t('planRun.done.train', { count: plan.goals.positionsPerDay });
    case 'openings':
      return t('planRun.done.openings');
    case 'endgames':
      return t('planRun.done.endgames');
    default:
      return t('train.complete.sessionDone');
  }
}

/**
 * Opens a plan step. `startFocus` restarts /training in place (a /training
 * session can't navigate to itself); without it /training is navigated to.
 * Returns false when the step can't be opened here (a lesson without a
 * target, or a free player's limit for it is used up — `guard` then shows the sheet).
 */
export function goToPlanStep(
  step: PlanStepId,
  plan: DailyPlan,
  deps: {
    navigate: (to: string, opts?: { state?: unknown }) => void;
    guard: (kind: QuotaKind) => boolean;
    startFocus?: (focus: TrainingFocus) => void;
  },
): boolean {
  const kind = quotaKindForStep(step);
  if (kind && !deps.guard(kind)) return false;
  if (step === 'lesson') {
    if (!plan.lessonTarget) return false;
    deps.navigate(plan.lessonTarget);
    return true;
  }
  if (step === 'train' || step === 'openings') {
    const focus = planStepFocus(step, plan);
    if (deps.startFocus) deps.startFocus(focus);
    else deps.navigate('/training', { state: focus });
    return true;
  }
  if (step === 'endgames') {
    deps.navigate(PLAN_ENDGAMES_PATH);
    return true;
  }
  if (step === 'play') {
    deps.navigate(PLAN_PLAY_PATH);
    return true;
  }
  return false;
}
