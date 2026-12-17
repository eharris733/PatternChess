import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useGameCount } from '../hooks/useGameCount';
import { startBlunderMaintenance } from '../services/blunderEnrichmentBackfill';
import { startEndgameScenarioVerification } from '../services/endgameScenarioVerifier';
import { startOpeningBackfill } from '../services/openingClassificationService';
import { startOpeningDeviationScan } from '../services/openingDeviationService';
import { DailyHabitCard } from '../components/insights/DailyHabitCard';
import { GetStartedHero } from '../components/insights/GetStartedHero';
import { FreshBlundersCard } from '../components/insights/FreshBlundersCard';
import { NextAskSlot } from '../components/email/NextAskSlot';
import { GoalLine } from '../components/today/GoalLine';
import { ExploreTiles } from '../components/today/ExploreTiles';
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
  const firstName =
    (profile?.displayName ??
      (user?.user_metadata?.full_name as string | undefined) ??
      user?.email?.split('@')[0] ??
      'there')
      .trim()
      .split(/\s+/)[0];

  // Today (2026-12-16 review, item 4): the goal line, the plan with one
  // button, and once it's done, Explore and "Change my plan". The insight
  // cards live on Vault → Stats ("Your stats").
  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        {isFirstRun ? (
          <>
            <span className="label">{t('dash.welcome')}</span>
            <h1 className="heading-xl">{t('dash.getStarted', { name: firstName })}</h1>
          </>
        ) : (
          <h1 className="heading-xl">{greeting(profile, firstName, t)}</h1>
        )}
      </header>

      {!isFirstRun && <GoalLine />}

      {!isFirstRun && <FreshBlundersCard />}

      {!isFirstRun && <NextAskSlot />}

      {isFirstRun ? <GetStartedHero /> : <DailyHabitCard />}

      {!isFirstRun && plan.allDone && <ExploreTiles plan={plan} />}

      {!isFirstRun && plan.allDone &&
        (changing ? (
          <ChangePlanPanel onClose={() => setChanging(false)} />
        ) : (
          <button
            type="button"
            className="self-start text-sm text-text-primary underline underline-offset-2"
            onClick={() => setChanging(true)}
            data-testid="change-plan-open"
          >
            {t('changePlan.open')}
          </button>
        ))}

      {!isFirstRun && !gamesLoading && gamesCount > 0 && (
        <Link to="/vault?tab=stats" className="self-start text-sm text-text-primary underline underline-offset-2" data-testid="your-stats">
          {t('today.yourStats')}
        </Link>
      )}
    </div>
  );
}

// The most-seen line carries the streak; a lapsed streak gets a welcome back.
function greeting(profile: UserProfile | null, firstName: string, t: Translator): string {
  if (profile && profile.currentStreakDays > 0) {
    const { alive } = streakStatus({
      currentStreakDays: profile.currentStreakDays,
      lastDrillLocalDate: profile.lastDrillLocalDate,
      timezone: profile.timezone,
      streakFreezes: profile.streakFreezes,
    });
    if (!alive) return t('dash.welcomeBack', { name: firstName });
    if (profile.currentStreakDays >= 2) return t('dash.dayStreak', { count: profile.currentStreakDays, name: firstName });
  }
  return t('dash.hey', { name: firstName });
}
