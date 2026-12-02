import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { supabaseService } from '../../services/supabaseService';
import { useOnboardingStore } from '../../state/onboardingStore';
import { BrandLockup } from '../BrandLogo';
import { CommitmentPicker } from '../CommitmentPicker';
import { useRatingFeedbackDefaults } from '../OnboardingFeedbackHelp';
import { ScanBoard } from './ScanBoard';
import { SwingCard } from './SwingCard';
import { ImportProgressHeader, useImportProgress } from './importProgress';
import { NoGamesFound } from './NoGamesFound';
import { useGameCount } from '../../hooks/useGameCount';
import {
  IMPROVEMENT_GOALS,
  LOSS_CAUSES,
  causeVerdict,
  type CauseVerdict,
  type CountedCause,
  type ImprovementGoal,
  type LossCause,
  type OnboardingAnswers,
} from '../../lib/onboardingQuestions';
import { setPersonProps, track } from '../../lib/analytics';
import type { Blunder } from '../../models/blunder';
import { useT, type Translator } from '../../i18n/useT';

/**
 * Multi-step onboarding (2026-11-30), shown while the first import runs:
 * 1. `first` — the player's biggest blunder so far (or the scan board until
 *    one is found), 2–3. two one-tap questions, 4. the daily commitment,
 * 5. `reveal` — their three biggest swings plus a line checking their answer
 *    against their games, then "Fix them now" drills exactly those first.
 * Import progress stays pinned on top. Every question can be skipped, and
 * "Skip to my blunders" jumps to the reveal once three positions exist.
 */
const STEPS = ['first', 'cause', 'goal', 'commit', 'reveal'] as const;
type Step = (typeof STEPS)[number];
/** Positions shown on the reveal (and drilled first by "Fix them now"). */
const REVEAL_COUNT = 3;

export function OnboardingSteps() {
  const t = useT();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const dismiss = useOnboardingStore((s) => s.dismiss);
  const progress = useImportProgress();
  const { phase, blundersFound } = progress;
  const analyzing = phase === 'fetching' || phase === 'analyzing';
  useRatingFeedbackDefaults(phase === 'analyzing' || phase === 'done');

  const [step, setStep] = useState<Step>('first');
  const [answers, setAnswers] = useState<OnboardingAnswers>({ v: 1 });

  // The biggest unattempted tactics, best first (polls while analysis runs).
  const showcaseQuery = useQuery({
    queryKey: ['blunders', 'showcase', profile?.id ?? null],
    queryFn: () => supabaseService.getShowcaseTactics(),
    enabled: !!profile && (blundersFound >= 1 || phase === 'done' || phase === 'error'),
    refetchInterval: analyzing ? 4000 : false,
  });
  const showcase = showcaseQuery.data ?? [];
  const top = showcase.slice(0, REVEAL_COUNT);

  // The import is over: done, failed, or never started this tab (a reload
  // inside the auto-sync window leaves the providers idle) once the game
  // count has answered. With zero games, say so and offer wider filters
  // instead of "No blunders found yet" and an empty plan.
  const gameCount = useGameCount();
  const importOver =
    phase === 'done' || phase === 'error' || (phase === 'idle' && gameCount.isFetched && !gameCount.isFetching);
  const noGames =
    importOver && phase !== 'error' && !gameCount.isFetching && gameCount.data === 0 && showcase.length === 0;
  const noGamesTracked = useRef(false);
  useEffect(() => {
    if (!noGames || noGamesTracked.current) return;
    noGamesTracked.current = true;
    track('onboarding_no_games', { step, rated_only: profile?.preferredRatedOnly ?? null });
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noGames]);

  const countsQuery = useQuery({
    queryKey: ['blunders', 'causeCounts', profile?.id ?? null],
    queryFn: () => supabaseService.getCauseCounts(),
    enabled: !!profile && step === 'reveal' && showcase.length > 0,
    refetchInterval: analyzing ? 5000 : false,
  });
  const verdict: CauseVerdict = countsQuery.data ? causeVerdict(answers.lossCause, countsQuery.data) : { kind: 'none' };

  useEffect(() => {
    track('onboarding_step_viewed', { step, positions_ready: showcase.length });
    // Only on step changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const shownRef = useRef(false);
  useEffect(() => {
    if (step !== 'reveal' || shownRef.current || top.length === 0) return;
    shownRef.current = true;
    track('showcase_shown', { count: top.length, top_swing: top[0].evalSwing, still_analyzing: analyzing });
  }, [step, top, analyzing]);

  const go = (next: Step) => setStep(next);
  const nextOf = (s: Step): Step => STEPS[Math.min(STEPS.indexOf(s) + 1, STEPS.length - 1)];
  const prevOf = (s: Step): Step => STEPS[Math.max(STEPS.indexOf(s) - 1, 0)];

  const answer = <K extends 'lossCause' | 'goal'>(key: K, value: OnboardingAnswers[K]) => {
    const next = { ...answers, [key]: value };
    setAnswers(next);
    track('onboarding_answered', { question: key, answer: value });
    setPersonProps({ onboarding_loss_cause: next.lossCause ?? null, onboarding_goal: next.goal ?? null });
    void supabaseService.saveOnboardingAnswers(next).catch((err) => console.warn('[onboarding] answers save failed', err));
    go(nextOf(step));
  };

  const finish = (leadWith: string[]) => {
    dismiss();
    // Non-null state skips the focus picker: straight into the due queue,
    // with the positions just shown first.
    navigate('/training', { state: leadWith.length > 0 ? { leadWith } : {} });
  };

  const canSkipToBlunders = step !== 'reveal' && showcase.length >= REVEAL_COUNT;
  const stepNumber = STEPS.indexOf(step) + 1;

  return (
    <div className="flex flex-col items-center min-h-[60vh] max-w-xl mx-auto gap-5 py-4" data-testid="onboarding-steps">
      <BrandLockup size="lg" />
      <ImportProgressHeader progress={progress} />

      {phase === 'error' && (
        <div className="w-full bg-incorrect/10 border-2 border-incorrect/50 text-incorrect rounded-none p-4 text-sm text-left">
          <div className="font-semibold mb-1">{t('onboarding.somethingWrong')}</div>
          <div className="text-text-primary">{progress.error ?? t('onboarding.import.syncFailed')}</div>
          <button type="button" onClick={() => navigate('/profile')} className="mt-3 text-text-primary underline">
            {t('onboarding.import.checkProfile')}
          </button>
        </div>
      )}

      <div className="w-full flex items-center justify-between text-xs font-mono text-text-primary" aria-live="polite">
        <span data-testid="onboarding-step-count">{t('onboarding.steps.count', { n: String(stepNumber), total: String(STEPS.length) })}</span>
        {canSkipToBlunders && (
          <button type="button" className="underline" onClick={() => go('reveal')} data-testid="onboarding-skip-to-blunders">
            {t('onboarding.steps.skipToBlunders')}
          </button>
        )}
      </div>

      <section className="w-full flex flex-col gap-4" data-testid={`onboarding-step-${step}`}>
        {noGames && (step === 'first' || step === 'reveal') && <NoGamesFound />}
        {!noGames && step === 'first' && (
          <FirstStep
            t={t}
            biggest={showcase[0] ?? null}
            analyzing={analyzing}
            onNext={() => go('cause')}
          />
        )}
        {step === 'cause' && (
          <QuestionStep
            title={t('onboarding.q.cause.title')}
            options={LOSS_CAUSES.map((id) => ({ id, label: t(`onboarding.cause.${id}`) }))}
            selected={answers.lossCause ?? null}
            onPick={(id) => answer('lossCause', id as LossCause)}
            onBack={() => go(prevOf(step))}
            onSkip={() => go(nextOf(step))}
            t={t}
            testId="onboarding-cause"
          />
        )}
        {step === 'goal' && (
          <QuestionStep
            title={t('onboarding.q.goal.title')}
            options={IMPROVEMENT_GOALS.map((id) => ({ id, label: t(`onboarding.goal.${id}`) }))}
            selected={answers.goal ?? null}
            onPick={(id) => answer('goal', id as ImprovementGoal)}
            onBack={() => go(prevOf(step))}
            onSkip={() => go(nextOf(step))}
            t={t}
            testId="onboarding-goal"
          />
        )}
        {step === 'commit' && (
          <>
            <h1 className="heading-lg">{t('onboarding.import.commitTitle')}</h1>
            <p className="text-text-primary">{t('onboarding.import.commitHelp')}</p>
            <CommitmentPicker />
            <StepNav t={t} onBack={() => go(prevOf(step))} onNext={() => go('reveal')} nextLabel={t('onboarding.steps.showBlunders')} />
          </>
        )}
        {!noGames && step === 'reveal' && (
          <RevealStep
            t={t}
            top={top}
            verdict={verdict}
            analyzing={analyzing}
            done={importOver}
            onFix={() => finish(top.map((b) => b.id))}
            onStart={() => finish([])}
            onBack={() => go(prevOf(step))}
          />
        )}
      </section>

      <p className="text-xs text-text-primary">{t('onboarding.import.autoSync')}</p>
    </div>
  );
}

function FirstStep({
  t,
  biggest,
  analyzing,
  onNext,
}: {
  t: Translator;
  biggest: Blunder | null;
  analyzing: boolean;
  onNext: () => void;
}) {
  if (!biggest) {
    return (
      <>
        <h1 className="heading-lg">{t('onboarding.first.scanningTitle')}</h1>
        <ScanBoard active={analyzing} />
        <p className="text-text-primary">{t('onboarding.first.whileWaiting')}</p>
        <StepNav t={t} onNext={onNext} nextLabel={t('onboarding.first.startQuestions')} />
      </>
    );
  }
  return (
    <>
      <h1 className="heading-lg">{t('onboarding.first.title')}</h1>
      <SwingCard blunder={biggest} testId="onboarding-biggest" />
      <p className="text-text-primary">{t('onboarding.first.body')}</p>
      <StepNav t={t} onNext={onNext} nextLabel={t('onboarding.first.next')} />
    </>
  );
}

function QuestionStep({
  title,
  options,
  selected,
  onPick,
  onBack,
  onSkip,
  t,
  testId,
}: {
  title: string;
  options: { id: string; label: string }[];
  selected: string | null;
  onPick: (id: string) => void;
  onBack: () => void;
  onSkip: () => void;
  t: Translator;
  testId: string;
}) {
  return (
    <>
      <h1 className="heading-lg">{title}</h1>
      <div className="flex flex-col gap-2" role="group" aria-label={title} data-testid={testId}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onPick(o.id)}
            aria-pressed={selected === o.id}
            data-option={o.id}
            className={clsx(
              'w-full text-left px-4 py-3 border-2 border-text-primary bg-surface shadow-card text-text-primary',
              'hover:bg-gold/10 focus-visible:outline focus-visible:outline-2',
              selected === o.id && 'bg-gold/20',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <StepNav t={t} onBack={onBack} onSkip={onSkip} />
    </>
  );
}

function RevealStep({
  t,
  top,
  verdict,
  analyzing,
  done,
  onFix,
  onStart,
  onBack,
}: {
  t: Translator;
  top: Blunder[];
  verdict: CauseVerdict;
  analyzing: boolean;
  done: boolean;
  onFix: () => void;
  onStart: () => void;
  onBack: () => void;
}) {
  if (top.length === 0) {
    if (!done) {
      return (
        <>
          <h1 className="heading-lg">{t('onboarding.reveal.waitingTitle')}</h1>
          <ScanBoard active={analyzing} />
          <p className="text-text-primary">{t('onboarding.reveal.waitingBody')}</p>
          <StepNav t={t} onBack={onBack} />
        </>
      );
    }
    return (
      <>
        <h1 className="heading-lg">{t('onboarding.reveal.cleanTitle')}</h1>
        <p className="text-text-primary">{t('onboarding.reveal.cleanBody')}</p>
        <StepNav t={t} onBack={onBack} onNext={onStart} nextLabel={t('onboarding.import.startPlan')} />
      </>
    );
  }
  return (
    <>
      <h1 className="heading-lg">{t('onboarding.reveal.title', { count: top.length })}</h1>
      {verdict.kind !== 'none' && (
        <p className="text-text-primary" data-testid="onboarding-verdict">
          {verdictLine(verdict, t)}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" data-testid="onboarding-reveal">
        {top.map((b) => (
          <SwingCard key={b.id} blunder={b} size="sm" />
        ))}
      </div>
      {analyzing && <p className="text-text-primary text-sm">{t('onboarding.reveal.soFar')}</p>}
      <StepNav t={t} onBack={onBack} onNext={onFix} nextLabel={t('onboarding.reveal.fix')} nextTestId="onboarding-fix" />
    </>
  );
}

function verdictLine(v: Exclude<CauseVerdict, { kind: 'none' }>, t: Translator): string {
  const what = (c: CountedCause) => t(`onboarding.cause.what.${c}`);
  const said = (c: CountedCause) => t(`onboarding.cause.said.${c}`);
  const total = String(v.total);
  if (v.kind === 'agree') {
    return t('onboarding.reveal.agree', { answer: said(v.cause), count: String(v.count), total, what: what(v.cause) });
  }
  if (v.kind === 'disagree') {
    return t('onboarding.reveal.disagree', {
      answer: said(v.cause),
      count: String(v.count),
      total,
      what: what(v.cause),
      topWhat: what(v.top),
      topCount: String(v.topCount),
    });
  }
  return t('onboarding.reveal.top', { count: String(v.topCount), total, what: what(v.top) });
}

function StepNav({
  t,
  onBack,
  onSkip,
  onNext,
  nextLabel,
  nextTestId,
}: {
  t: Translator;
  onBack?: () => void;
  onSkip?: () => void;
  onNext?: () => void;
  nextLabel?: string;
  nextTestId?: string;
}) {
  return (
    <div className="flex items-center gap-3 mt-1">
      {onBack && (
        <button type="button" className="btn-outline" onClick={onBack}>
          {t('onboarding.steps.back')}
        </button>
      )}
      {onSkip && (
        <button type="button" className="btn-outline" onClick={onSkip} data-testid="onboarding-skip">
          {t('onboarding.steps.skip')}
        </button>
      )}
      {onNext && (
        <button type="button" className="btn-primary ml-auto" onClick={onNext} data-testid={nextTestId ?? 'onboarding-next'}>
          {nextLabel}
        </button>
      )}
    </div>
  );
}
