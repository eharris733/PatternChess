import { useEffect, useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useDailyPlan } from '../../hooks/useDailyPlan';
import type { TrainingFocus } from '../../routes/training/trainingFocus';
import { TrophyIcon } from '../icons/TrophyIcon';
import { useT } from '../../i18n/useT';
import { goToPlanStep, nextStepCopy, quotaKindForStep, stepDoneLine } from '../plan/planRun';
import { PlanInterstitial } from '../plan/PlanInterstitial';
import { useDailyQuota } from '../../hooks/useDailyQuota';
import { flushTrainingWrites } from '../../state/trainingStore';
import { Skeleton } from '../Skeleton';
import { openDailyLimit } from '../../state/supporterUnlockStore';
import { FIXED_DAILY_LIMIT } from '../../lib/dailyLimit';
import { DailyLimitCountdown } from '../supporter/DailyLimitCountdown';

// The first session that finishes the whole plan says so; later ones say "Session done".
const PLAN_DONE_KEY = 'pc:plan-done-shown';

function claimPlanDone(today: string): boolean {
  try {
    if (window.localStorage.getItem(PLAN_DONE_KEY) === today) return false;
    window.localStorage.setItem(PLAN_DONE_KEY, today);
    return true;
  } catch {
    return false;
  }
}

/**
 * The summary shown when a training session finishes. "Keep training"
 * continues in the same focus (an openings session stays in openings); a
 * focus that came from /openings or /endgames also offers the way back.
 * The headline reads "Today's plan: done" only when every plan step is done
 * (the same `useDailyPlan` verdict as the dashboard checklist); otherwise it
 * says "Session done" and points at the next unfinished step.
 */
export function TrainingCompleteScreen({
  totalCorrect,
  totalAttempted,
  focusLabel = null,
  returnLabel = null,
  onReturn = null,
  onKeepTraining,
  onBackToDashboard,
  onStartFocus,
  sessionFocused = false,
  cappedOut = false,
  cappedKind = null,
  limitResetsAt = null,
  planRun = false,
  planStep = 'train',
}: {
  totalCorrect: number;
  totalAttempted: number;
  /** The session's focus ("Opening reviews", "Fork"); Keep training stays in it. */
  focusLabel?: string | null;
  /** "Back to Openings" / "Back to Endgames" when the focus has a home page. */
  returnLabel?: string | null;
  onReturn?: (() => void) | null;
  onKeepTraining: () => void;
  onBackToDashboard: () => void;
  /** Start another /training focus in place (the "Next" nudge for the Train and Openings steps). */
  onStartFocus: (focus: TrainingFocus) => void;
  /** The session had a focus, so "Keep training" doesn't continue the main queue. */
  sessionFocused?: boolean;
  /**
   * A free player reached today's Train goal (trainingStore.cappedOut): the
   * day's positions are done, more training is a Supporter perk.
   */
  cappedOut?: boolean;
  /** Which daily limit capped the session (trainingStore.cappedKind). */
  cappedKind?: 'positions' | 'openings' | null;
  /** When the limits reset (useDailyQuota().resetsAt), for the countdown. */
  limitResetsAt?: number | null;
  /** The session was part of a plan run: move on to the next step after a short beat. */
  planRun?: boolean;
  /** Which plan step this session ran. */
  planStep?: 'train' | 'openings';
}) {
  const { profile } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const plan = useDailyPlan();
  const today = plan.today;

  // The session row is written after every drill; refetch so the counts include it.
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ['training', 'drillsToday'] });
    void queryClient.invalidateQueries({ queryKey: ['training', 'totals'] });
  }, [queryClient]);
  // Judge the plan only once its counts have caught up with this session.
  const fetchingTraining = useIsFetching({ queryKey: ['training'] });
  const fetchingBlunders = useIsFetching({ queryKey: ['blunders'] });
  const settled = !plan.pending && fetchingTraining === 0 && fetchingBlunders === 0;
  const [planDone, setPlanDone] = useState(false);
  useEffect(() => {
    if (settled && plan.allDone && claimPlanDone(today)) setPlanDone(true);
  }, [settled, plan.allDone, today]);

  // The next unfinished step, unless "Keep training" already is it (or the
  // Train step is capped for today).
  const nextStep = settled && !plan.allDone ? plan.nextStep : null;
  const nudge = nextStep && !(nextStep === 'train' && (!sessionFocused || cappedOut)) ? nextStep : null;
  const nudgeCopy = nudge ? nextStepCopy(nudge, plan, t) : null;
  const goNext = () => {
    if (nudge === 'lesson' && plan.lessonTarget) navigate(plan.lessonTarget);
    else if (nudge === 'train') onStartFocus(plan.practiceNext ? { practiceAhead: true } : {});
    else if (nudge === 'openings')
      onStartFocus({ kindFilter: 'opening', returnTo: '/openings', ...(plan.openingsDue > 0 ? {} : { practiceAhead: true }) });
    else if (nudge === 'endgames') navigate('/endgames');
  };

  // Plan run: the next unfinished step follows after a short interstitial,
  // unless the player stops here (then this screen shows as usual).
  // The drill lists behind the Openings count only refresh once this session's
  // writes are flushed, so judge the next step after that.
  const quota = useDailyQuota();
  const [stopped, setStopped] = useState(false);
  const [flushed, setFlushed] = useState(!planRun);
  useEffect(() => {
    if (!planRun) return;
    let live = true;
    void flushTrainingWrites().finally(() => live && setFlushed(true));
    return () => {
      live = false;
    };
  }, [planRun]);
  const runNext = planRun && !stopped && flushed && settled && !plan.allDone ? plan.nextStep : null;
  if (runNext) {
    const copy = nextStepCopy(runNext, plan, t);
    const kind = quotaKindForStep(runNext);
    const locked = kind != null && quota[kind].locked;
    return (
      <PlanInterstitial
        doneLine={stepDoneLine(planStep, plan, t)}
        nextTitle={copy.title}
        action={copy.action}
        locked={locked}
        href={runNext === 'play' ? plan.playHref : null}
        // A lesson opens a video page: wait for the tap.
        auto={runNext !== 'lesson'}
        onGo={() => {
          if (kind != null && quota[kind].locked) {
            openDailyLimit({ kind, limit: quota[kind].limit, resetsAt: quota.resetsAt });
            setStopped(true);
            return;
          }
          if (!goToPlanStep(runNext, plan, { navigate, guard: () => true, startFocus: onStartFocus })) setStopped(true);
        }}
        onStop={() => setStopped(true)}
      />
    );
  }
  // Still working out the next step: a placeholder, not a flash of the summary.
  if (planRun && !stopped && (!flushed || !settled)) {
    return (
      <div className="max-w-md mx-auto card flex flex-col items-center gap-4" aria-busy="true" data-testid="plan-run-pending">
        <Skeleton className="h-12 w-12" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  const streak = profile?.currentStreakDays ?? 0;
  const streakToday = streak > 0 && profile?.lastDrillLocalDate === today;

  const limitKind = cappedKind ?? 'positions';
  const limitCount = limitKind === 'positions' ? plan.goals.positionsPerDay : FIXED_DAILY_LIMIT.openings;

  const pct = totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0;
  return (
    <div className="max-w-md mx-auto card text-center flex flex-col gap-4" data-testid="training-complete">
      <TrophyIcon className="h-14 w-14 self-center text-gold-dark" />
      <h1 className="heading-lg">
        {planDone
          ? t('train.complete.planDone')
          : cappedOut
            ? t(limitKind === 'positions' ? 'limit.title.positions' : 'limit.title.openings')
            : t('train.complete.sessionDone')}
      </h1>
      {totalAttempted > 0 && (
        <p className="text-text-primary">
          {t('train.complete.recall', { pct, correct: totalCorrect, total: totalAttempted })}
        </p>
      )}
      {cappedOut && (
        <div className="flex flex-col items-center gap-2" data-testid="training-capped">
          <p className="text-text-primary">
            {t(limitKind === 'positions' ? 'limit.body.positions' : 'limit.body.openings', { count: limitCount })}
          </p>
          {limitResetsAt != null && <DailyLimitCountdown resetsAt={limitResetsAt} className="text-sm" />}
        </div>
      )}
      {streakToday && <p className="text-text-primary">{t('train.complete.day', { count: streak })}</p>}
      {focusLabel && (
        <p className="text-sm text-text-primary" data-testid="complete-focus">
          {t('train.complete.focus', { focus: focusLabel })}
        </p>
      )}
      {settled && plan.allDone && !planDone && (
        <p className="text-sm text-text-primary" data-testid="complete-plan-done">
          {t('plan.allDone')}
        </p>
      )}
      {nudge && nudgeCopy && (
        <div
          className="flex items-center justify-between gap-3 border-2 border-text-primary/15 px-3 py-2 text-left"
          data-testid="complete-next"
        >
          <span className="flex min-w-0 flex-col">
            <span className="label">{t('train.complete.next')}</span>
            <span className="text-sm text-text-primary">{nudgeCopy.title}</span>
          </span>
          {nudge === 'play' && plan.playHref ? (
            <a
              href={plan.playHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline h-9 px-4 text-xs shrink-0 whitespace-nowrap"
            >
              {nudgeCopy.action}
            </a>
          ) : (
            <button type="button" className="btn-outline h-9 px-4 text-xs shrink-0 whitespace-nowrap" onClick={goNext}>
              {nudgeCopy.action}
            </button>
          )}
        </div>
      )}
      {cappedOut ? (
        <button
          className="btn-primary"
          data-testid="training-capped-upsell"
          onClick={() =>
            openDailyLimit({ kind: limitKind, limit: limitCount, resetsAt: limitResetsAt ?? Date.now() })
          }
        >
          {t('limit.cta')}
        </button>
      ) : (
        <button className="btn-primary" onClick={onKeepTraining}>
          {t('train.complete.keepTraining')}
        </button>
      )}
      {onReturn && returnLabel && (
        <button className="btn-outline" onClick={onReturn}>
          {returnLabel}
        </button>
      )}
      <button className="btn-outline" onClick={onBackToDashboard}>
        {t('train.complete.backToDashboard')}
      </button>
    </div>
  );
}
