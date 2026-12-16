import { useEffect, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useDailyPlan, type PlanStepId } from '../../hooks/useDailyPlan';
import { stepAfter, usePlanStepStart } from '../../hooks/usePlanStepStart';
import type { TrainingFocus } from '../../routes/training/trainingFocus';
import { refreshPlanCounts } from '../../state/trainingStore';
import { TrophyIcon } from '../icons/TrophyIcon';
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
import { CommitmentPicker } from '../CommitmentPicker';
import { EmailAskCard } from '../email/EmailAskCard';
import { emailAskVariant } from '../../lib/asks';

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
  runStep = null,
  unlimited = false,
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
  /** The session was a step of today's plan run: move on to the next step. */
  planRun?: boolean;
  /** Which plan step the session drilled (Train or Openings). */
  runStep?: Extract<PlanStepId, 'train' | 'openings'> | null;
  /** A supporter: a capped plan-run step is just the plan, never a limit. */
  unlimited?: boolean;
}) {
  const { profile, user } = useAuth();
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
  const emailReady = !!profile?.emailOptIn && (!!user?.email || !!profile?.contactEmailVerifiedAt);
  // Day one also picks the daily commitment (default Regular) and, for a
  // Lichess sign-in, asks for the address the day-two gate will want
  // (2026-12-03: both moved here out of onboarding).
  const [emailAskOpen, setEmailAskOpen] = useState(true);
  const emailAsk =
    firstDay && user?.provider === 'lichess' && profile
      ? emailAskVariant({
          authEmail: user.email,
          contactEmail: profile.contactEmail,
          contactEmailVerified: !!profile.contactEmailVerifiedAt,
          optIn: profile.emailOptIn,
        })
      : null;
  const emailTime = profile
    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).format(new Date(2026, 0, 1, profile.emailHour))
    : '';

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

  const pct = totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0;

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
            {t('train.complete.recall', { pct, correct: totalCorrect, total: totalAttempted })}
          </p>
        )}
        <PlanHandoff plan={plan} step={nudge} onGo={startStep} onStay={() => setStayed(true)} />
        <button className="btn-outline" onClick={onBackToDashboard}>
          {t('train.complete.backToDashboard')}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto card text-center flex flex-col gap-4" data-testid="training-complete">
      <TrophyIcon className="h-14 w-14 self-center text-gold-dark" />
      <h1 className="heading-lg">
        {planDone
          ? t('train.complete.planDone')
          : firstDay && totalCorrect > 0
            ? t('train.complete.firstDay', { count: totalCorrect })
          : (planRun ? stepFinished : cappedOut)
            ? t((runStep ?? limitKind) === 'openings' ? 'limit.title.openings' : 'limit.title.positions')
            : t('train.complete.sessionDone')}
      </h1>
      {totalAttempted > 0 && (
        <p className="text-text-primary">
          {t('train.complete.recall', { pct, correct: totalCorrect, total: totalAttempted })}
        </p>
      )}
      {cappedOut && !planRun && !unlimited && (
        <div className="flex flex-col items-center gap-2" data-testid="training-capped">
          <p className="text-text-primary">
            {t(limitKind === 'positions' ? 'limit.body.positions' : 'limit.body.openings', { count: limitCount })}
          </p>
          {limitResetsAt != null && <DailyLimitCountdown resetsAt={limitResetsAt} className="text-sm" />}
        </div>
      )}
      {firstDay && (
        <div className="flex flex-col gap-1 border-2 border-text-primary p-3 text-left" data-testid="complete-tomorrow">
          <span className="label">{t('train.complete.tomorrowTitle')}</span>
          <p className="text-text-primary">{t('train.complete.tomorrow', { count: totalAttempted })}</p>
          {emailReady && <p className="text-text-primary">{t('train.complete.emailAt', { time: emailTime })}</p>}
        </div>
      )}
      {firstDay && (
        <div className="flex flex-col gap-2 text-left" data-testid="complete-commitment">
          <span className="label">{t('train.complete.howMany')}</span>
          <CommitmentPicker compact />
        </div>
      )}
      {emailAsk === 'add-address' && emailAskOpen && (
        <div className="text-left" data-testid="complete-email-ask">
          <EmailAskCard variant="add-address" onClose={() => setEmailAskOpen(false)} />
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
        <button className={planRun && nudge ? 'btn-outline' : 'btn-primary'} onClick={onKeepTraining}>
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
