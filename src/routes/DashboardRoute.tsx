import { greetingName } from '../lib/greetingName';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { useGameCount } from '../hooks/useGameCount';
import { startBlunderMaintenance } from '../services/blunderEnrichmentBackfill';
import { startEndgameScenarioVerification } from '../services/endgameScenarioVerifier';
import { startOpeningBackfill } from '../services/openingClassificationService';
import { startOpeningDeviationScan } from '../services/openingDeviationService';
import { ChangePlanLink, DailyHabitCard } from '../components/insights/DailyHabitCard';
import { GetStartedHero } from '../components/insights/GetStartedHero';
import { FreshBlundersCard } from '../components/insights/FreshBlundersCard';
import { NextAskSlot } from '../components/email/NextAskSlot';
import { KnightHero } from '../components/dashboard/KnightHero';
import { DashboardNotices } from '../components/dashboard/DashboardNotices';
import { TrophyCase } from '../components/dashboard/TrophyCase';
import { DashboardTour } from '../components/dashboard/DashboardTour';
import { YourGame } from '../components/today/YourGame';
import { Explore } from '../components/today/Explore';
import { startEndgameRecordBackfill } from '../services/endgameRecordBackfill';
import { ChangePlanPanel } from '../components/today/ChangePlanPanel';
import { useDailyPlan } from '../hooks/useDailyPlan';
import { streakStatus } from '../services/streakService';
import type { UserProfile } from '../models/userProfile';
import { useT, type Translator } from '../i18n/useT';

// Background jobs wait this long after the dashboard mounts.
const JOB_START_DELAY_MS = 3_000;

/** Start a background job after a delay; the returned cleanup cancels or stops it. */
function deferJob(start: () => () => void): () => void {
  let stop: (() => void) | null = null;
  const timer = setTimeout(() => {
    stop = start();
  }, JOB_START_DELAY_MS);
  return () => {
    clearTimeout(timer);
    stop?.();
  };
}

export function DashboardRoute() {
  const t = useT();
  const { profile, user } = useAuth();
  const gameCountQuery = useGameCount();
  const plan = useDailyPlan();
  const [changing, setChanging] = useState(false);

  // All four jobs start a few seconds after mount (deferJob) so their count
  // queries, engine boot and CPU work don't compete with the dashboard's own
  // first load.
  // Quietly enrich legacy blunders and deepen shallow first-pass analyses
  // (timed re-analysis of evals + solution PVs) while the user is here; stops
  // on unmount so training/review get the engine to themselves.
  useEffect(() => deferJob(startBlunderMaintenance), []);
  // Deep re-check of newly derived endgame scenarios; yields to the worker
  // above (same engine) and picks up on the next visit if it had to.
  useEffect(() => deferJob(startEndgameScenarioVerification), []);
  // Classify openings on games that predate the position-based classifier.
  // Pure CPU (no engine), so it runs alongside the two workers above.
  useEffect(() => deferJob(startOpeningBackfill), []);
  useEffect(() => deferJob(startEndgameRecordBackfill), []);
  // Walk games through the opening book for /openings (network), then score
  // the exits on the engine — yielding to the two engine workers above.
  useEffect(() => deferJob(startOpeningDeviationScan), []);

  // One count call (never the full games list: dashboard cards must not gate on it).
  const gamesLoading = gameCountQuery.isPending;
  const gamesCount = gameCountQuery.data ?? 0;
  const hasAccount = !!(profile?.lichessUsername || profile?.chesscomUsername);
  // First-run: never linked an external account and no games (uploaded PGNs
  // count as games, so a PGN-only user falls out of this state once they
  // import).
  const isFirstRun = !gamesLoading && !hasAccount && gamesCount === 0;
  const firstName = greetingName({
    displayName: profile?.displayName,
    fullName: user?.user_metadata?.full_name as string | undefined,
    email: user?.email,
    lichess: profile?.lichessUsername,
    chesscom: profile?.chesscomUsername,
  });

  if (isFirstRun) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <header className="flex flex-col gap-1">
          <span className="label">{t('dash.welcome')}</span>
          <h1 className="heading-xl">{firstName ? t('dash.getStarted', { name: firstName }) : t('dash.getStartedNoName')}</h1>
        </header>
        <GetStartedHero />
      </div>
    );
  }

  // The knight's dashboard (B2, 2027-01-01): the player's knight with its
  // rank and gold beside today's workout, then what's waiting (one box each),
  // then the player's game, the trophy case and Explore. On a laptop the
  // knight and the workout sit side by side and the boxes pair up under
  // them; a phone stacks knight, workout, boxes. Every card that has
  // nothing returns null, and the gaps live on the containers, so nothing
  // leaves a hole.
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      {changing ? (
        <ChangePlanPanel onClose={() => setChanging(false)} />
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-6">
            <KnightHero greeting={greeting(profile, firstName, t)} />
            <div className="flex min-w-0 flex-col gap-4" data-tour="workout">
              <DailyHabitCard onChangePlan={() => setChanging(true)} />
              {/* The finished workout folds to one line, so its link sits under it. */}
              {plan.allDone && <ChangePlanLink onClick={() => setChanging(true)} />}
              <NextAskSlot />
            </div>
          </div>
          <DashboardNotices plan={plan} />

          <FreshBlundersCard />

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            {!gamesLoading && gamesCount > 0 && (
              <div className="min-w-0">
                <YourGame plan={plan} />
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-6" data-tour="explore">
              <TrophyCase />
              <Explore plan={plan} />
            </div>
          </div>
          <DashboardTour ready={!plan.drillsPending && !gamesLoading} />
        </>
      )}
    </div>
  );
}

// The most-seen line carries the streak; a lapsed streak gets a welcome back.
function greeting(profile: UserProfile | null, firstName: string | null, t: Translator): string {
  if (profile && profile.currentStreakDays > 0) {
    const { alive } = streakStatus({
      currentStreakDays: profile.currentStreakDays,
      lastDrillLocalDate: profile.lastDrillLocalDate,
      timezone: profile.timezone,
      streakFreezes: profile.streakFreezes,
    });
    if (!alive) return firstName ? t('dash.welcomeBack', { name: firstName }) : t('dash.welcomeBackNoName');
    if (profile.currentStreakDays >= 2)
      return firstName
        ? t('dash.dayStreak', { count: profile.currentStreakDays, name: firstName })
        : t('dash.dayStreakNoName', { count: profile.currentStreakDays });
  }
  return firstName ? t('dash.hey', { name: firstName }) : t('dash.heyNoName');
}
