import { useEffect, useState, useRef } from 'react';
import { GoldTally } from '../gold/GoldTally';
import { TomorrowLine } from './TomorrowLine';
import { useRentClaim } from '../../hooks/useJourney';
import { useDailyGoldClaim } from '../../hooks/useDailyGold';
import { useIsFetching } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useDailyPlan, type PlanStepId } from '../../hooks/useDailyPlan';
import { stepAfter, usePlanStepStart } from '../../hooks/usePlanStepStart';
import type { TrainingFocus } from '../../routes/training/trainingFocus';
import { refreshPlanCounts } from '../../state/trainingStore';
import { useT } from '../../i18n/useT';
import { openDailyLimit } from '../../state/supporterUnlockStore';
import { DailyLimitCountdown } from '../supporter/DailyLimitCountdown';
import { MasteryDots } from '../MasteryDots';
import { Skeleton } from '../Skeleton';
import { SPACED_REPETITION_DAYS } from '../../models/blunder';
import { detectTimezone, localDate } from '../../services/streakService';
import { track } from '../../lib/analytics';
import { inShowcase } from '../../lib/showcase';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { PlanDoneSummary } from '../today/PlanDoneSummary';
import { Recommended } from '../today/Recommended';
import { SessionSegments } from './SessionSegments';
import { OpeningPicker, openingFamilyName } from './OpeningPicker';
import { openingPicks, openingSession } from '../../lib/openingPicks';
import { useDrillsOfKind } from '../../hooks/useDrillsOfKind';
import { useOpeningTable } from '../../hooks/useOpeningTable';
import { useQuotaGuard } from '../../hooks/useDailyQuota';
import { useSupporterCheckout } from '../../hooks/useSupporterCheckout';
import { useSupporterPricing } from '../../hooks/useSupporterPricing';
import { defaultPlanForBand, formatUsd } from '../../lib/regionalPricing';
import { useCycleDistribution } from '../../hooks/useCycleDistribution';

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

const NONE_PLAYED: ReadonlySet<string> = new Set();

/** The main button never waits longer than this for the plan's counts. */
const SETTLE_MS = 4_000;

/**
 * The card after a training session (one way forward, 2026-12-19): the
 * result, the mastery boxes it filled, one main button and one link back. The
 * button is the plan's next goal, or more of the same once the plan is done.
 * An openings session started by hand keeps "Keep going" on its opening plus
 * "Choose another opening" (OpeningPicker). Nothing moves on by itself, so
 * achievements and rewards that pop up stay on screen.
 *
 * The session that finishes the whole plan shows "Today's plan: done" instead
 * (the same `useDailyPlan` verdict as the dashboard checklist).
 */
export function TrainingCompleteScreen({
  totalCorrect,
  totalAttempted,
  boxesUp = 0,
  mastered = 0,
  returnLabel = null,
  onReturn = null,
  campaignNext = null,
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
  missed = 0,
  sessionKind = 'blunders',
  sessionOpening = null,
  playedIds = NONE_PLAYED,
}: {
  totalCorrect: number;
  totalAttempted: number;
  /** What the session drilled, for the headline ("Blunders: 8 of 10 first try"). */
  sessionKind?: 'blunders' | 'openings';
  /** The one opening the session drilled (`openingKey`), or null when it mixed several. */
  sessionOpening?: string | null;
  /** Positions this session showed: the next one of the same opening puts them last. */
  playedIds?: ReadonlySet<string>;
  /** Positions that moved up a mastery box, and those that reached mastered. */
  boxesUp?: number;
  mastered?: number;
  /** "Back to the campaign" when the session was a campaign tactics stop: the one link back. */
  returnLabel?: string | null;
  onReturn?: (() => void) | null;
  /** A campaign tactics stop: the main button leads on to its duel ("Duel Radomir"). */
  campaignNext?: { label: string; go: () => void } | null;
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
  /** The session's segments (`segmentResults`). */
  results?: boolean[];
  /** Positions missed on the first try: solved since, and due again tomorrow. */
  missed?: number;
}) {
  const { profile } = useAuth();
  const t = useT();
  const plan = useDailyPlan();
  useDailyGoldClaim(plan.allDone);
  useRentClaim(true);
  const { checkout, pending: checkoutPending, error: checkoutError } = useSupporterCheckout();
  const { pricing, band, ready: bandReady } = useSupporterPricing();
  const upsellPlan = defaultPlanForBand(band);
  // Never-trained positions from the player's games (openings have their own limit).
  const backlog = useCycleDistribution().data?.newPositions ?? 0;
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
    // Once per completed session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The paywall view, once the band is the server's.
  const capLogged = useRef(false);
  useEffect(() => {
    if (!cappedOut || unlimited || !bandReady || capLogged.current) return;
    capLogged.current = true;
    track('daily_cap_hit', { kind: cappedKind ?? 'positions', source: 'session', band });
  }, [cappedOut, unlimited, bandReady, cappedKind, band]);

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
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setWaited(true), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, []);
  const [planDone, setPlanDone] = useState(false);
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

  const openings = runStep === 'openings' || sessionKind === 'openings';
  const [picking, setPicking] = useState(false);
  const { quota, guard } = useQuotaGuard();
  const drillsQuery = useDrillsOfKind('opening');
  const { table } = useOpeningTable({ enabled: openings });
  const openingDrills = openings ? [...(drillsQuery.data?.values() ?? [])] : [];
  const picks = openingPicks(openingDrills, table?.rows ?? []);
  const openingName = sessionOpening ? openingFamilyName(sessionOpening.slice(0, -2)) : null;
  const drillOpening = (key: string, name: string) => {
    const focus = openingSession(openingDrills, key, name, playedIds);
    if (focus && guard('openings')) onStartFocus(focus);
  };
  const keepGoing = () => {
    if (sessionOpening && openingName && picks.some((p) => p.key === sessionOpening)) drillOpening(sessionOpening, openingName);
    else onKeepTraining();
  };

  const limitKind = cappedKind ?? 'positions';
  const limitCount = quota.limits[limitKind];
  const backlogDays = Math.ceil(backlog / Math.max(1, limitCount));

  // The whole plan is done (the session that finished it, or any run of it):
  // one screen with the summary and what to explore (2026-12-16 review, item 10).
  if (planDone || (planRun && settled && plan.allDone)) {
    return (
      <div className="max-w-2xl mx-auto flex flex-col gap-5" data-testid="training-complete" data-plan-done="true">
        <h1 className="heading-lg">{t('train.complete.planDone')}</h1>
        <GoldTally />
        <TomorrowLine />
        <PlanDoneSummary plan={plan} showGoal />
        <Recommended plan={plan} />
        <button type="button" className="self-start text-sm text-text-primary underline underline-offset-2" onClick={onBackToDashboard}>
          {t('train.complete.backToDashboard')}
        </button>
      </div>
    );
  }

  if (picking) {
    return (
      <OpeningPicker
        picks={picks}
        justPlayed={sessionOpening}
        onPick={(p) => drillOpening(p.key, openingFamilyName(p.family))}
        onBack={() => setPicking(false)}
      />
    );
  }

  // What the next session would hold: everything due, up to today's limit.
  const moreLeft = Math.min(plan.dueCount ?? 0, quota.positions.remaining ?? Infinity);
  // An extra session: the plan was already done when it ended.
  const extra = settled && plan.allDone && !planRun;
  const limited = cappedOut && !planRun && !unlimited;
  // An openings session started by hand offers openings, until today's are used up.
  const goOn = nudge && (planRun || !openings || limited) ? nudge : null;
  const back = onReturn && returnLabel ? { label: returnLabel, go: onReturn } : null;
  const progress = [
    missed > 0 && totalCorrect > 0 ? t('train.complete.firstTry', { count: totalCorrect }) : null,
    boxesUp > 0 ? t('train.complete.movedUp', { count: boxesUp }) : null,
    missed > 0 ? t('train.complete.backTomorrow', { count: missed }) : null,
  ].filter(Boolean);

  const upsell = (
    // One tap to Stripe on the band's default plan (annual in band D); "See plans" opens the full sheet.
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        className="btn-primary"
        data-testid="training-capped-upsell"
        disabled={checkoutPending != null}
        onClick={() => checkout(upsellPlan, 'complete_screen')}
      >
        {checkoutPending === 'checkout' ? t('supporterUnlock.opening') : t('supporterUnlock.oneClick')}
      </button>
      <p className="text-center text-xs text-text-primary" data-testid="training-capped-terms">
        {upsellPlan === 'annual'
          ? t('supporterPlan.perYear', { amount: formatUsd(pricing.annual.perYear) })
          : t('supporterPlan.perMonth', { amount: formatUsd(pricing.monthly.perMonth) })}
 · {t('supporterPlan.cancel')}{' '}
        <button
          type="button"
          className="underline underline-offset-2"
          data-testid="training-capped-plans"
          onClick={() =>
            openDailyLimit({ kind: limitKind, limit: limitCount, resetsAt: limitResetsAt ?? Date.now() })
          }
        >
          {t('supporterUnlock.seePlans')}
        </button>
      </p>
      {checkoutError && <p className="text-incorrect text-sm">{checkoutError}</p>}
    </div>
  );

  return (
    <div className="max-w-md mx-auto card flex flex-col gap-4" data-testid="training-complete">
      {extra && (
        <span className="self-start border-2 border-gold-dark bg-accent/15 px-2 py-0.5 font-mono text-xs font-bold" data-testid="complete-extra">
          {t('train.complete.extra')}
        </span>
      )}
      <h1 className="heading-lg" data-testid="complete-headline">
        {totalAttempted === 0
          ? limited
            ? t(limitKind === 'openings' ? 'limit.title.openings' : 'limit.title.positions')
            : t('train.complete.sessionDone')
          : openings && openingName
            ? t('train.complete.openingTrained', { opening: openingName, count: totalAttempted })
            : t('train.complete.trained', { count: totalAttempted })}
      </h1>
      {results.length > 0 && <SessionSegments results={results} />}
      <GoldTally />
      {totalAttempted > 0 && <TomorrowLine />}
      {mastered > 0 && (
        <p className="flex items-center gap-3 text-text-primary" data-testid="complete-mastered">
          <MasteryDots cycleNumber={SPACED_REPETITION_DAYS.length} pop />
          {t('train.complete.mastered', { count: mastered })}
        </p>
      )}
      {progress.length > 0 && (
        <p className="text-text-primary" data-testid="complete-progress">
          {progress.join(' ')}
        </p>
      )}
      {limited && (!goOn || totalAttempted === 0) && (
        <div className="flex flex-col gap-2" data-testid="training-capped">
          <p className="text-text-primary">
            {t(limitKind === 'positions' ? 'limit.body.positions' : 'limit.body.openings', { count: limitCount })}
          </p>
          {limitKind === 'positions' && backlog > 0 && (
            <p className="text-text-primary" data-testid="training-capped-backlog">
              {t('limit.backlog.body', { count: backlog })}
              {backlogDays >= 2 ? ` ${t('limit.backlog.pace', { limit: limitCount, days: backlogDays })}` : ''}
            </p>
          )}
          {limitResetsAt != null && <DailyLimitCountdown resetsAt={limitResetsAt} className="text-sm" />}
        </div>
      )}
      {campaignNext && totalAttempted > 0 ? (
        <button type="button" className="btn-primary" onClick={campaignNext.go} data-testid="campaign-to-duel">
          {campaignNext.label}
        </button>
      ) : !settled && !waited ? (
        // The plan's counts decide which button this is: never swap it under a finger.
        <Skeleton className="h-11 w-full" />
      ) : goOn && limited ? (
        // Capped with another step to go: the checkout stays, the next step sits under it
        // (2026-12-30 audit: the sidebar's limit page offered only "Start endgames").
        <div className="flex flex-col gap-3">
          {upsell}
          <button type="button" className="btn-outline" onClick={() => startStep(goOn)} data-testid="plan-run-go" data-step={goOn}>
            {t(`planRun.go.${goOn}`)}
          </button>
        </div>
      ) : goOn ? (
        <button type="button" className="btn-primary" onClick={() => startStep(goOn)} data-testid="plan-run-go" data-step={goOn}>
          {t(`planRun.go.${goOn}`)}
        </button>
      ) : cappedOut && !unlimited ? (
        upsell
      ) : openings ? (
        <>
          <button type="button" className="btn-primary" onClick={keepGoing} data-testid="keep-training">
            {t('train.complete.keepGoing')}
          </button>
          {picks.length > 1 && (
            <button type="button" className="btn-outline" onClick={() => setPicking(true)} data-testid="choose-opening">
              {t('train.complete.chooseOpening')}
            </button>
          )}
        </>
      ) : (
        <button type="button" className="btn-primary" onClick={onKeepTraining} data-testid="keep-training">
          {moreLeft > 0 ? t('train.complete.moreBlunders', { count: moreLeft }) : t('train.complete.keepGoing')}
        </button>
      )}
      <button
        type="button"
        className="self-center text-sm text-text-primary underline underline-offset-2"
        onClick={back ? back.go : onBackToDashboard}
        data-testid="complete-back"
      >
        {back ? back.label : t('train.complete.backToDashboard')}
      </button>
    </div>
  );
}
