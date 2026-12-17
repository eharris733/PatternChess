import { useEffect, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useDailyPlan, type PlanStepId } from '../../hooks/useDailyPlan';
import { stepAfter, usePlanStepStart } from '../../hooks/usePlanStepStart';
import type { TrainingFocus } from '../../routes/training/trainingFocus';
import { refreshPlanCounts } from '../../state/trainingStore';
import { PlanHandoff, PlanRunNext } from '../insights/PlanRunNext';
import { useT } from '../../i18n/useT';
import { openDailyLimit } from '../../state/supporterUnlockStore';
import { fixedDailyLimit } from '../../lib/dailyLimit';
import { DailyLimitCountdown } from '../supporter/DailyLimitCountdown';
import { KeepPlayingFree } from '../supporter/KeepPlayingFree';
import { detectTimezone, localDate } from '../../services/streakService';
import { track } from '../../lib/analytics';
import { inShowcase } from '../../lib/showcase';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { PlanDoneSummary } from '../today/PlanDoneSummary';
import { ExploreTiles } from '../today/ExploreTiles';
import { SessionSegments } from './SessionSegments';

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
 *
 * A plan run (`planRun`, started from the plan card) headlines the finished
 * step and moves on to the next unfinished one by itself (`PlanRunNext`).
 */
export function TrainingCompleteScreen({
  totalCorrect,
  totalAttempted,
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
  runStep = null,
  unlimited = false,
  results = [],
  sessionKind = 'blunders',
}: {
  totalCorrect: number;
  totalAttempted: number;
  /** What the session drilled, for the headline ("Blunders: 8 of 10 first try"). */
  sessionKind?: 'blunders' | 'openings';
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
  /** The session was a step of today's plan run: move on to the next step. */
  planRun?: boolean;
  /** Which plan step the session drilled (Train or Openings). */
  runStep?: Extract<PlanStepId, 'train' | 'openings'> | null;
  /** A supporter: a capped plan-run step is just the plan, never a limit. */
  unlimited?: boolean;
  /** First-attempt result per position, in the order played (trainingStore.sessionLog). */
  results?: boolean[];
}) {
  const { profile } = useAuth();
  const t = useT();
  const plan = useDailyPlan();
  const today = plan.today;

  // The account's first day: say what they fixed and why to come back tomorrow.
  const tz = profile?.timezone ?? detectTimezone();
  const totals = useTrainingTotals();
  const firstDay =
    !!profile &&
    inShowcase(totals.data?.positions) &&
    localDate(tz, profile.createdAt) === today &&
    !planRun &&
    totalAttempted > 0;
  useEffect(() => {
    track('training_session_completed', {
      positions_attempted: totalAttempted,
      positions_correct: totalCorrect,
      capped: cappedOut,
      plan_run: planRun,
      first_day: firstDay,
    });
    if (cappedOut && !unlimited) track('daily_cap_hit', { kind: cappedKind ?? 'positions', source: 'session' });
    // Once per completed session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every drill write lands first, then the plan's counts refetch, so the
  // verdict (and the next session's caps) include this session.
  const [refreshed, setRefreshed] = useState(false);
  useEffect(() => {
    let live = true;
    void refreshPlanCounts().finally(() => {
      if (live) setRefreshed(true);
    });
    return () => {
      live = false;
    };
  }, []);
  // Judge the plan only once its counts have caught up with this session.
  const fetchingTraining = useIsFetching({ queryKey: ['training'] });
  const fetchingBlunders = useIsFetching({ queryKey: ['blunders'] });
  const settled = refreshed && !plan.pending && fetchingTraining === 0 && fetchingBlunders === 0;
  const [planDone, setPlanDone] = useState(false);
  const [stayed, setStayed] = useState(false);
  useEffect(() => {
    if (settled && plan.allDone && claimPlanDone(today)) setPlanDone(true);
  }, [settled, plan.allDone, today]);

  // Whether the run's step is done, from the refreshed counts (a capped
  // session isn't proof: the counts are what the plan card shows).
  const stepFinished =
    settled && planRun && runStep != null && (runStep === 'train' ? plan.trainDone : plan.openingsDone);
  // The next unfinished step, unless "Keep training" already is it (or the
  // Train step is capped for today). A plan run always moves on.
  const nextStep = settled && !plan.allDone ? stepAfter(plan, planRun ? runStep : null, stepFinished) : null;
  const nudge =
    nextStep && (planRun || !(nextStep === 'train' && (!sessionFocused || cappedOut))) ? nextStep : null;
  const startStep = usePlanStepStart(plan, onStartFocus);

  const streak = profile?.currentStreakDays ?? 0;
  const streakToday = streak > 0 && profile?.lastDrillLocalDate === today;

  const limitKind = cappedKind ?? 'positions';
  const limitCount = limitKind === 'positions' ? plan.goals.positionsPerDay : fixedDailyLimit('openings', plan.goals.level);


  // A plan-run step is done and another waits: the hand-off screen, nothing
  // else, until "Stay here" brings back the usual summary.
  if (planRun && stepFinished && nudge && !planDone && !stayed) {
    return (
      <div className="max-w-md mx-auto card flex flex-col gap-4" data-testid="training-complete" data-handoff="true">
        <h1 className="heading-lg text-center">
          {t(runStep === 'openings' ? 'limit.title.openings' : 'limit.title.positions')}
        </h1>
        {totalAttempted > 0 && (
          <p className="text-center text-text-primary">
            {runStep === 'openings'
              ? t('train.complete.openingsLine', { count: totalAttempted, correct: totalCorrect })
              : t('train.complete.blundersLine', { correct: totalCorrect, total: totalAttempted })}
          </p>
        )}
        {results.length > 0 && <SessionSegments results={results} />}
        <PlanHandoff plan={plan} step={nudge} onGo={startStep} onStay={() => setStayed(true)} />
        <button className="btn-outline" onClick={onBackToDashboard}>
          {t('train.complete.backToDashboard')}
        </button>
      </div>
    );
  }

  // The whole plan is done (the session that finished it, or any run of it):
  // one screen with the summary and what to explore (2026-12-16 review, item 10).
  if (planDone || (planRun && settled && plan.allDone)) {
    return (
      <div className="max-w-2xl mx-auto flex flex-col gap-5" data-testid="training-complete" data-plan-done="true">
        <h1 className="heading-lg">{t('train.complete.planDone')}</h1>
        <PlanDoneSummary plan={plan} showGoal />
        <ExploreTiles plan={plan} />
        <button className="btn-outline self-start" onClick={onBackToDashboard}>
          {t('train.complete.backToDashboard')}
        </button>
      </div>
    );
  }

  const openings = runStep === 'openings' || sessionKind === 'openings';
  const missed = results.filter((r) => !r).length;
  // An extra session: the plan was already done when it ended.
  const extra = settled && plan.allDone && !planRun;
  return (
    <div className="max-w-md mx-auto card flex flex-col gap-4" data-testid="training-complete">
      {extra && (
        <span className="self-start border-2 border-gold-dark bg-accent/15 px-2 py-0.5 font-mono text-xs font-bold" data-testid="complete-extra">
          {t('train.complete.extra')}
        </span>
      )}
      <h1 className="heading-lg" data-testid="complete-headline">
        {cappedOut && !planRun && !unlimited
          ? t(limitKind === 'openings' ? 'limit.title.openings' : 'limit.title.positions')
          : totalAttempted === 0
            ? t('train.complete.sessionDone')
            : openings
              ? t('train.complete.openingsLine', { count: totalAttempted, correct: totalCorrect })
              : t('train.complete.blundersLine', { correct: totalCorrect, total: totalAttempted })}
      </h1>
      {results.length > 0 && <SessionSegments results={results} />}
      {missed > 0 && (
        <p className="text-text-primary" data-testid="complete-missed">
          {t('train.complete.missedBack', { count: missed })}
        </p>
      )}
      {firstDay && <p className="text-text-primary">{t('train.complete.tomorrow', { count: totalAttempted })}</p>}
      {cappedOut && !planRun && !unlimited && (
        <div className="flex flex-col gap-2" data-testid="training-capped">
          <p className="text-text-primary">
            {t(limitKind === 'positions' ? 'limit.body.positions' : 'limit.body.openings', { count: limitCount })}
          </p>
          {limitResetsAt != null && <DailyLimitCountdown resetsAt={limitResetsAt} className="text-sm" />}
        </div>
      )}
      {streakToday && <p className="text-text-primary">{t('train.complete.day', { count: streak })}</p>}
      {nudge && <PlanRunNext plan={plan} step={nudge} onGo={startStep} auto={planRun && !stayed} />}
      {cappedOut && !planRun && !unlimited && <KeepPlayingFree source="complete" />}
      {cappedOut && !unlimited ? (
        <button
          className={planRun && nudge ? 'btn-outline' : 'btn-primary'}
          data-testid="training-capped-upsell"
          onClick={() =>
            openDailyLimit({ kind: limitKind, limit: limitCount, resetsAt: limitResetsAt ?? Date.now() })
          }
        >
          {t('limit.cta')}
        </button>
      ) : (
        <button className={nudge ? 'btn-outline' : 'btn-primary'} onClick={onKeepTraining} data-testid="keep-training">
          {openings
            ? t('train.complete.moreOpenings')
            : t('train.complete.moreBlunders', { count: plan.goals.positionsPerDay })}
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
