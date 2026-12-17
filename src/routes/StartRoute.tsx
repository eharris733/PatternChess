import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { BrandLockup } from '../components/BrandLogo';
import { PlatformLogo } from '../components/icons/PlatformLogos';
import { ProgressBar } from '../components/ProgressBar';
import { useAuth } from '../auth/useAuth';
import { useT, useLabel, type Translator } from '../i18n/useT';
import { track } from '../lib/analytics';
import {
  COMMITMENT_LABEL,
  COMMITMENT_MINUTES,
  COMMITMENT_PRESETS,
  openingsPerDay,
  playoutsPerDay,
  type CommitmentPreset,
} from '../lib/dailyGoal';
import { FOCUS_AREAS, MAX_FOCUS_AREAS, type FocusArea } from '../lib/onboardingQuestions';
import { middleStepOrder, planBuildPercent, stallReason } from '../lib/planBuild';
import {
  formatTopPercent,
  poolFromPercentile,
  poolHistogram,
  targetRange,
  topPercent,
  type RatingPool,
} from '../lib/ratingTarget';
import { timeControlKey } from '../lib/timeControlLabel';
import { prefetchRoutes } from '../lib/routePrefetch';
import { markWalkthroughPending } from '../lib/drillWalkthrough';
import { useImportProgress } from '../components/onboarding/importProgress';
import { useStartGuestImport } from '../hooks/useGuestStart';
import { preloadStockfish } from '../hooks/useStockfish';
import { GuestStartError, endGuest } from '../services/guestService';
import {
  defaultPicks,
  fetchLichessPercentile,
  fetchPlayerRatings,
  mainTimeControl,
  ONBOARDING_TIME_CONTROLS,
  type TimeControlRating,
} from '../services/playerRatings';
import { saveOnboardingAnswers, updateDailyGoals } from '../services/db/profiles';
import { useSyncStore } from '../state/syncStore';
import {
  ONBOARDING_STEPS,
  useGuestOnboardingStore,
  type OnboardingStep,
} from '../state/guestOnboardingStore';
import type { TimeControlCategory } from '../services/chessApiService';

/** The minutes slider's stops, in order (5 / 10 / 15 / 20). */
const LEVELS: CommitmentPreset[] = ['casual', 'regular', 'serious', 'obsessed'];

/**
 * /start (2026-12-16): the onboarding after the landing username, one
 * question per screen. Time controls first (unskippable; it creates the
 * guest account, which starts the import), then a target rating, minutes a
 * day and what to work on (all skippable) while the games load, then the
 * plan. "Start with blunders" opens the first drill with a short walkthrough.
 */
export function StartRoute() {
  const s = useGuestOnboardingStore();
  const { session, loading } = useAuth();
  const t = useT();

  useEffect(() => {
    if (s.username) track('onboarding_step_viewed', { step: s.step, flow: 'web' });
  }, [s.step, s.username]);
  // The guest went away (signed out elsewhere, expired): start over.
  const guestGone = !loading && s.started && !session;
  const clear = s.clear;
  useEffect(() => {
    if (guestGone) clear();
  }, [guestGone, clear]);

  if (!s.platform || !s.username || guestGone) return <Navigate to="/" replace />;
  if (!loading && session && !session.user.isGuest) return <Navigate to="/dashboard" replace />;

  const steps: Record<OnboardingStep, ReactNode> = {
    tc: <TimeControlStep />,
    target: <TargetStep />,
    minutes: <MinutesStep />,
    focus: <FocusStep />,
    plan: <PlanStep />,
  };

  return (
    <div className="min-h-dvh bg-bg text-text-primary flex flex-col" data-testid="onboarding">
      <header className="shrink-0 h-12 sm:h-14 border-b-2 border-text-primary bg-surface flex items-center gap-3 px-3 sm:px-5">
        <Link to="/" aria-label="PatternChess" className="shrink-0">
          <BrandLockup size="md" />
        </Link>
        <span className="ml-auto inline-flex items-center gap-1.5 text-sm" data-testid="onboarding-player">
          <PlatformLogo platform={s.platform === 'lichess' ? 'lichess' : 'chesscom'} className="h-4 w-4" />
          {s.username}
        </span>
        <NotYouButton />
      </header>
      <main id="main" className="flex-1 w-full max-w-lg mx-auto px-4 py-6 sm:py-10 flex flex-col gap-6">
        <StepSegments step={s.step} label={t('onb.step', { at: String(ONBOARDING_STEPS.indexOf(s.step) + 1), total: String(ONBOARDING_STEPS.length) })} />
        {steps[s.step]}
        {s.started && s.step !== 'plan' && <BuildLine />}
      </main>
    </div>
  );
}

function NotYouButton() {
  const t = useT();
  const navigate = useNavigate();
  const started = useGuestOnboardingStore((s) => s.started);
  const clear = useGuestOnboardingStore((s) => s.clear);
  return (
    <button
      type="button"
      className="text-xs underline shrink-0"
      onClick={() => {
        clear();
        if (started) void endGuest().then(() => navigate('/'));
        else navigate('/');
      }}
      data-testid="onboarding-not-you"
    >
      {t('guest.notYou')}
    </button>
  );
}

function StepSegments({ step, label }: { step: OnboardingStep; label: string }) {
  const at = ONBOARDING_STEPS.indexOf(step);
  return (
    <div className="flex gap-1.5" role="progressbar" aria-label={label} aria-valuemin={1} aria-valuemax={ONBOARDING_STEPS.length} aria-valuenow={at + 1}>
      {ONBOARDING_STEPS.map((id, i) => (
        <span
          key={id}
          className={clsx('h-1.5 flex-1 border border-text-primary/30', i <= at ? 'bg-gold-dark' : 'bg-text-primary/10')}
        />
      ))}
    </div>
  );
}

function StepCard({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="heading-lg">{title}</h1>
        {hint && <p className="text-sm text-text-primary">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function StepButtons({
  onNext,
  nextLabel,
  onSkip,
  disabled,
  testId,
}: {
  onNext: () => void;
  nextLabel: string;
  onSkip?: () => void;
  disabled?: boolean;
  testId: string;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-4">
      <button type="button" className="btn-primary flex-1" onClick={onNext} disabled={disabled} data-testid={`${testId}-next`}>
        {nextLabel}
      </button>
      {onSkip && (
        <button type="button" className="text-sm underline" onClick={onSkip} data-testid={`${testId}-skip`}>
          {t('onb.skip')}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- time controls

function TimeControlStep() {
  const t = useT();
  const { platform, username, ratings, picked, patch } = useGuestOnboardingStore();
  const startImport = useStartGuestImport();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The engine loads while they choose (never on the landing page itself).
    preloadStockfish();
  }, []);

  useEffect(() => {
    if (ratings || !platform || !username) return;
    const controller = new AbortController();
    fetchPlayerRatings(platform, username, controller.signal)
      .then((r) => {
        const { picked: current } = useGuestOnboardingStore.getState();
        patch({ ratings: r, picked: current.length > 0 ? current : defaultPicks(r) });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        // No ratings: the tiles still work, without numbers.
        patch({ ratings: ONBOARDING_TIME_CONTROLS[platform].map((tc) => ({ tc, rating: null, games: 0 })) });
      });
    return () => controller.abort();
  }, [platform, username, ratings, patch]);

  if (!platform) return null;
  const rows: TimeControlRating[] =
    ratings ?? ONBOARDING_TIME_CONTROLS[platform].map((tc) => ({ tc, rating: null, games: 0 }));
  const toggle = (tc: TimeControlCategory) =>
    patch({ picked: picked.includes(tc) ? picked.filter((p) => p !== tc) : [...picked, tc] });

  const next = async () => {
    setBusy(true);
    setError(null);
    try {
      await startImport(picked);
      track('onboarding_answered', { step: 'tc', time_controls: picked, flow: 'web' });
      const main = mainTimeControl(rows, picked);
      const hasRating = rows.some((r) => r.tc === main && r.rating != null);
      patch({ started: true, step: hasRating ? 'target' : 'minutes' });
    } catch (e) {
      setError(e instanceof GuestStartError && e.code === 'rate-limited' ? t('guest.err.rateLimited') : t('guest.err.start'));
      setBusy(false);
    }
  };

  return (
    <StepCard title={t('onb.tc.title')} hint={t('onb.tc.hint')}>
      <div className="grid grid-cols-2 gap-3" data-testid="onb-tc-options">
        {rows.map((r) => {
          const on = picked.includes(r.tc);
          return (
            <button
              key={r.tc}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(r.tc)}
              className={clsx(
                'flex flex-col items-start gap-1 border-2 p-3 text-left transition-colors',
                on ? 'border-text-primary bg-gold/20 shadow-card' : 'border-text-primary/30 bg-surface hover:border-text-primary',
              )}
              data-testid={`onb-tc-${r.tc}`}
            >
              <span className="label">{t(timeControlKey(r.tc))}</span>
              <span className="font-mono text-2xl tabular-nums">{ratings ? (r.rating ?? '–') : '…'}</span>
              <span className="text-xs">
                {ratings ? (r.games > 0 ? t('onb.tc.games', { count: r.games }) : t('onb.tc.noGames')) : t('onb.tc.lookup')}
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-incorrect text-sm">
          {error}
        </p>
      )}
      <StepButtons
        testId="onb-tc"
        onNext={() => void next()}
        nextLabel={busy ? t('guest.starting') : t('onb.continue')}
        disabled={busy || picked.length === 0}
      />
    </StepCard>
  );
}

// ---------------------------------------------------------------- target rating

function TargetStep() {
  const t = useT();
  const { platform, username, ratings, picked, target, patch } = useGuestOnboardingStore();
  const main = mainTimeControl(ratings ?? [], picked);
  const current = ratings?.find((r) => r.tc === main)?.rating ?? null;
  const [pool, setPool] = useState<RatingPool | null>(null);

  useEffect(() => {
    if (platform !== 'lichess' || !username || !main || current == null) return;
    const controller = new AbortController();
    void fetchLichessPercentile(username, main, controller.signal).then((pct) => {
      if (pct != null && !controller.signal.aborted) setPool(poolFromPercentile(current, pct, main));
    });
    return () => controller.abort();
  }, [platform, username, main, current]);

  // Nothing to aim from (no rating in that time control): skip the question.
  useEffect(() => {
    if (current == null) patch({ step: 'minutes' });
  }, [current, patch]);
  if (current == null || !main) return null;

  const range = targetRange(current);
  const value = target ?? range.start;
  const tcName = t(timeControlKey(main)).toLowerCase();
  // The histogram shows the whole pool up to the slider's top; the slider
  // sits under its own stretch of it, so the handle lines up with the bars.
  const lo = pool ? Math.min(range.min - 200, Math.round(pool.mean - 2.2 * pool.spread)) : range.min;
  const hi = range.max;
  const bars = pool ? poolHistogram(pool, lo, hi, 36) : null;
  const sliderOffset = ((range.min - lo) / (hi - lo)) * 100;

  const next = (skip: boolean) => {
    if (skip) patch({ target: null, step: 'minutes' });
    else {
      track('onboarding_answered', { step: 'target', target: value, from: current, tc: main, flow: 'web' });
      patch({ target: value, step: 'minutes' });
    }
  };

  return (
    <StepCard title={t('onb.target.title', { tc: tcName })} hint={t('onb.target.now', { rating: String(current) })}>
      <div className="flex flex-col gap-3 border-2 border-text-primary bg-surface p-4 shadow-card">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-mono text-4xl tabular-nums" data-testid="onb-target-value">
            {value}
          </span>
          <span className="font-mono text-sm tabular-nums">+{value - current}</span>
        </div>
        {bars && (
          <div className="flex h-16 items-end gap-px" aria-hidden="true" data-testid="onb-target-histogram">
            {bars.map((b) => (
              <span
                key={b.rating}
                className={clsx(
                  'flex-1',
                  b.rating >= current && b.rating <= value ? 'bg-gold-dark' : 'bg-text-primary/20',
                )}
                style={{ height: `${Math.max(4, b.height * 100)}%` }}
              />
            ))}
          </div>
        )}
        <input
          type="range"
          min={range.min}
          max={range.max}
          step={10}
          value={value}
          onChange={(e) => patch({ target: Number(e.target.value) })}
          style={bars ? { marginLeft: `${sliderOffset}%`, width: `${100 - sliderOffset}%` } : undefined}
          className="w-full accent-gold-dark"
          aria-label={t('onb.target.title', { tc: tcName })}
          data-testid="onb-target-slider"
        />
        {pool && (
          <p className="text-sm" data-testid="onb-target-top">
            {t('onb.target.top', { pct: formatTopPercent(topPercent(pool, value)), tc: tcName })}
          </p>
        )}
      </div>
      <StepButtons testId="onb-target" onNext={() => next(false)} nextLabel={t('onb.continue')} onSkip={() => next(true)} />
    </StepCard>
  );
}

// ---------------------------------------------------------------- minutes a day

function MinutesStep() {
  const t = useT();
  const label = useLabel();
  const { level, target, patch } = useGuestOnboardingStore();
  const index = Math.max(0, LEVELS.indexOf(level));
  const goals = COMMITMENT_PRESETS[level];

  const next = (skip: boolean) => {
    const chosen = skip ? 'regular' : level;
    if (!skip) track('onboarding_answered', { step: 'minutes', level: chosen, minutes: COMMITMENT_MINUTES[chosen], flow: 'web' });
    patch({ level: chosen, step: 'focus' });
  };

  return (
    <StepCard title={t('onb.minutes.title')} hint={target ? t('onb.minutes.hintTarget', { target: String(target) }) : undefined}>
      <div className="flex flex-col gap-3 border-2 border-text-primary bg-surface p-4 shadow-card">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-mono text-4xl tabular-nums" data-testid="onb-minutes-value">
            {t('onb.minutes.value', { minutes: String(COMMITMENT_MINUTES[level]) })}
          </span>
          <span className="label" data-testid="onb-minutes-level">
            {label('commitment', level, COMMITMENT_LABEL[level])}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={LEVELS.length - 1}
          step={1}
          value={index}
          onChange={(e) => patch({ level: LEVELS[Number(e.target.value)] })}
          className="w-full accent-gold-dark"
          aria-label={t('onb.minutes.title')}
          aria-valuetext={t('onb.minutes.value', { minutes: String(COMMITMENT_MINUTES[level]) })}
          data-testid="onb-minutes-slider"
        />
        <div className="flex justify-between font-mono text-xs tabular-nums" aria-hidden="true">
          {LEVELS.map((l) => (
            <span key={l}>{COMMITMENT_MINUTES[l]}</span>
          ))}
        </div>
        <p className="text-sm">{planLine(t, level, goals.positionsPerDay, goals.gamesPerDay)}</p>
      </div>
      <StepButtons testId="onb-minutes" onNext={() => next(false)} nextLabel={t('onb.continue')} onSkip={() => next(true)} />
    </StepCard>
  );
}

function planLine(t: Translator, level: CommitmentPreset, positions: number, games: number): string {
  return [
    t('commitment.unit.positions', { count: positions }),
    t('commitment.unit.openings', { count: openingsPerDay(level) }),
    t('commitment.unit.endgames', { count: playoutsPerDay(level) }),
    ...(games > 0 ? [t('commitment.unit.games', { count: games })] : []),
  ].join(', ');
}

// ---------------------------------------------------------------- focus

const FOCUS_KEY = {
  blunders: 'onb.focus.blunders',
  openings: 'onb.focus.openings',
  endgames: 'onb.focus.endgames',
  tactics: 'onb.focus.tactics',
  converting: 'onb.focus.converting',
  defending: 'onb.focus.defending',
} as const satisfies Record<FocusArea, string>;

function FocusStep() {
  const t = useT();
  const { focus, level, target, ratings, picked, patch } = useGuestOnboardingStore();
  const { refreshProfile } = useAuth();
  const full = focus.length >= MAX_FOCUS_AREAS;
  const toggle = (f: FocusArea) => {
    if (focus.includes(f)) patch({ focus: focus.filter((x) => x !== f) });
    else if (!full) patch({ focus: [...focus, f] });
  };

  const next = () => {
    track('onboarding_answered', { step: 'focus', focus, flow: 'web' });
    patch({ step: 'plan' });
    // Saved in the background: the plan never waits on it.
    const main = mainTimeControl(ratings ?? [], picked);
    const from = ratings?.find((r) => r.tc === main)?.rating ?? undefined;
    void Promise.all([
      updateDailyGoals({ level, ...COMMITMENT_PRESETS[level] }),
      saveOnboardingAnswers({
        v: 1,
        ...(target && main ? { target: { tc: main, rating: target, ...(from ? { from } : {}) } } : {}),
        ...(focus.length > 0 ? { focus } : {}),
      }),
    ])
      .then(() => refreshProfile())
      .catch((e) => console.warn('[onboarding] could not save the answers', e));
  };

  return (
    <StepCard title={t('onb.focus.title')} hint={t('onb.focus.hint')}>
      <div className="flex flex-wrap gap-2" data-testid="onb-focus-options">
        {FOCUS_AREAS.map((f) => {
          const on = focus.includes(f);
          return (
            <button
              key={f}
              type="button"
              aria-pressed={on}
              disabled={!on && full}
              onClick={() => toggle(f)}
              className={clsx(
                'border-2 px-3 py-2 font-mono text-sm transition-colors disabled:opacity-40',
                on ? 'border-text-primary bg-gold/20 shadow-card' : 'border-text-primary/30 bg-surface hover:border-text-primary',
              )}
              data-testid={`onb-focus-${f}`}
            >
              {t(FOCUS_KEY[f])}
            </button>
          );
        })}
      </div>
      <StepButtons testId="onb-focus" onNext={next} nextLabel={t('onb.focus.seePlan')} />
    </StepCard>
  );
}

// ---------------------------------------------------------------- the plan

function PlanStep() {
  const t = useT();
  const navigate = useNavigate();
  const { level, target, focus, patch } = useGuestOnboardingStore();
  const goals = COMMITMENT_PRESETS[level];
  const progress = useImportProgress();
  const pct = planBuildPercent(progress);

  useEffect(() => {
    // The pages after the first drills, fetched while they read the plan.
    prefetchRoutes(['/training']);
  }, []);

  const rows = useMemo(() => {
    const middle = middleStepOrder(focus).map((id) =>
      id === 'openings'
        ? { id, title: t('onb.plan.openings'), detail: t('commitment.unit.openings', { count: openingsPerDay(level) }) }
        : { id, title: t('onb.plan.endgames'), detail: t('commitment.unit.endgames', { count: playoutsPerDay(level) }) },
    );
    return [
      { id: 'blunders', title: t('onb.plan.blunders'), detail: t('commitment.unit.positions', { count: goals.positionsPerDay }) },
      ...middle,
      ...(goals.gamesPerDay > 0
        ? [{ id: 'play', title: t('onb.plan.play'), detail: t('commitment.unit.games', { count: goals.gamesPerDay }) }]
        : []),
    ];
  }, [focus, level, goals.positionsPerDay, goals.gamesPerDay, t]);

  const start = () => {
    track('onboarding_answered', { step: 'plan', build_pct: pct, flow: 'web' });
    markWalkthroughPending();
    patch({ finished: true });
    navigate('/training');
  };

  return (
    <StepCard
      title={target ? t('onb.plan.titleTarget', { target: String(target) }) : t('onb.plan.title')}
      hint={t('onb.plan.sub', { minutes: String(COMMITMENT_MINUTES[level]) })}
    >
      <ol className="flex flex-col border-2 border-text-primary bg-surface shadow-card" data-testid="onb-plan-steps">
        {rows.map((r, i) => (
          <li
            key={r.id}
            className={clsx('flex items-center gap-3 px-4 py-3', i > 0 && 'border-t-2 border-text-primary/15')}
            data-testid={`onb-plan-${r.id}`}
          >
            <span className="font-mono text-sm tabular-nums w-5">{i + 1}</span>
            <span className="label flex-1">{r.title}</span>
            <span className="font-mono text-sm tabular-nums">{r.detail}</span>
          </li>
        ))}
      </ol>
      <BuildLine />
      <button type="button" className="btn-primary" onClick={start} data-testid="onb-plan-start">
        {t('onb.plan.start')}
      </button>
    </StepCard>
  );
}

// ---------------------------------------------------------------- build progress

/** "Building your plan N%", with what is slow and a Retry when it stalls. */
function BuildLine() {
  const t = useT();
  const { profile } = useAuth();
  const progress = useImportProgress();
  const triggerNow = useSyncStore((s) => s.triggerNow);
  const pct = planBuildPercent(progress);
  const changedAt = useRef(Date.now());
  const last = useRef(`${progress.phase}|${progress.fetched}|${progress.analyzeIndex}|${progress.blundersFound}`);
  const [, tick] = useState(0);
  const key = `${progress.phase}|${progress.fetched}|${progress.analyzeIndex}|${progress.blundersFound}`;
  if (key !== last.current) {
    last.current = key;
    changedAt.current = Date.now();
  }
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 5000);
    return () => window.clearInterval(id);
  }, []);
  const stall = stallReason(progress, Date.now() - changedAt.current);
  const platformName = profile?.lichessUsername ? 'Lichess' : 'Chess.com';
  const retry = () => {
    changedAt.current = Date.now();
    if (profile) void triggerNow(profile);
  };

  return (
    <div className="flex flex-col gap-2" aria-live="polite" data-testid="onb-build">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>{pct >= 100 ? t('onb.build.ready') : t('onb.build.progress', { pct: String(pct) })}</span>
        {progress.blundersFound > 0 && (
          <span className="font-mono text-xs tabular-nums">{t('onboarding.import.foundSoFar', { count: progress.blundersFound })}</span>
        )}
      </div>
      <ProgressBar current={pct} total={100} />
      {(progress.phase === 'error' || stall) && (
        <div className="flex items-center justify-between gap-3 border-2 border-text-primary/30 p-2 text-sm" data-testid="onb-build-stall">
          <span>
            {progress.phase === 'error'
              ? (progress.error ?? t('onboarding.import.syncFailed'))
              : stall === 'site'
                ? t('onb.build.slowSite', { platform: platformName })
                : t('onb.build.slowEngine')}
          </span>
          <button type="button" className="btn-outline h-8 px-3 text-xs shrink-0" onClick={retry} data-testid="onb-build-retry">
            {t('onb.build.retry')}
          </button>
        </div>
      )}
    </div>
  );
}
