import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import { useSyncStore } from '../state/syncStore';
import { useOnboardingStore } from '../state/onboardingStore';
import type { ProviderProgress } from '../services/syncService';
import { ProgressBar } from './ProgressBar';
import { BrandLockup } from './BrandLogo';
import { MiniBoard } from './MiniBoard';
import { ScanBoard } from './onboarding/ScanBoard';
import { CommitmentPicker } from './CommitmentPicker';
import { OnboardingFeedbackHelp } from './OnboardingFeedbackHelp';
import { freshBlunderLine } from '../content/freshBlunderLines';
import { fetchingLine, summarizeFetch } from '../lib/syncProgress';
import { PlatformLogo, type PlatformId } from './icons/PlatformLogos';
import { useT } from '../i18n/useT';

type Phase = 'fetching' | 'analyzing' | 'done' | 'error' | 'idle';

function combinedPhase(active: ProviderProgress[]): Phase {
  if (active.length === 0) return 'idle';
  const phases = active.map((p) => p.phase);
  if (phases.includes('error')) return 'error';
  if (phases.includes('fetching') || phases.includes('inserting')) return 'fetching';
  if (phases.includes('analyzing')) return 'analyzing';
  if (phases.every((p) => p === 'done')) return 'done';
  return 'idle';
}

export function OnboardingImport() {
  const navigate = useNavigate();
  const t = useT();
  const { profile } = useAuth();
  const providers = useSyncStore((s) => s.providers);
  const dismiss = useOnboardingStore((s) => s.dismiss);

  const active: ProviderProgress[] = [];
  if (profile?.lichessUsername) active.push(providers.lichess);
  if (profile?.chesscomUsername) active.push(providers.chesscom);

  const phase = combinedPhase(active);
  const sources: { platform: PlatformId; username: string }[] = [
    ...(profile?.lichessUsername ? [{ platform: 'lichess' as const, username: profile.lichessUsername }] : []),
    ...(profile?.chesscomUsername ? [{ platform: 'chesscom' as const, username: profile.chesscomUsername }] : []),
  ];

  const fetched = active.reduce((sum, p) => sum + p.fetched, 0);
  const inserted = active.reduce((sum, p) => sum + p.inserted, 0);
  const totalTarget = active.reduce((sum, p) => sum + (p.total ?? 200), 0);
  // Live count while the sites send games: "Fetching games… 57 of 200 (3 months back)".
  const fetchSummary = summarizeFetch(active);

  const analyzeIndex = active.reduce((sum, p) => sum + p.analyzeGameIndex, 0);
  const analyzeTotal = active.reduce((sum, p) => sum + p.analyzeGamesTotal, 0);
  const blundersFound = active.reduce((sum, p) => sum + p.blundersFound, 0);

  const errorMsg = active.find((p) => p.error)?.error ?? null;

  // Preview the first trainable position as soon as analysis finds one, so
  // the first drill is one click away instead of after the whole import.
  // Polls while analysis runs (one row) until a position shows up.
  const hasBlunder = blundersFound >= 1;
  const firstQuery = useQuery({
    queryKey: ['blunders', 'onboardingFirst', profile?.id ?? null],
    queryFn: () => supabaseService.getFirstDueTactic(profile!.id),
    enabled: !!profile && hasBlunder,
    refetchInterval: (q) => (q.state.data ? false : 4000),
  });
  const first = firstQuery.data ?? null;

  const onContinue = () => {
    dismiss();
    // Non-null state skips the focus picker: straight into the due queue.
    navigate('/training', { state: {} });
  };

  const onEditProfile = () => {
    navigate('/profile');
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] max-w-xl mx-auto text-center">
      <BrandLockup size="lg" className="mb-4" />
      <p className="text-text-primary mb-8">
        {t('onboarding.import.lede')}
      </p>

      {(phase === 'fetching' || phase === 'analyzing') && <ScanBoard active />}

      {first && (
        <section
          className="w-full mb-6 bg-surface rounded-none p-6 border-2 border-text-primary shadow-card flex flex-col sm:flex-row gap-5 items-center text-left"
          data-testid="onboarding-first-position"
        >
          <MiniBoard
            fen={first.fen}
            orientation={first.sideToMove === 'black' ? 'black' : 'white'}
            className="w-40 shrink-0"
          />
          <div className="flex flex-col gap-3">
            <span className="label">{t('onboarding.import.firstReady')}</span>
            <p className="text-text-primary">
              {first.sideToMove === 'black'
                ? t('onboarding.import.firstBodyBlack', { move: first.moveNumber })
                : t('onboarding.import.firstBodyWhite', { move: first.moveNumber })}
            </p>
            <button type="button" onClick={onContinue} className="btn-primary self-start">
              {t('onboarding.import.solveNow')}
            </button>
          </div>
        </section>
      )}

      <div className="w-full space-y-6 bg-surface rounded-none p-6 border-2 border-text-primary shadow-card">
        <Step
          label={t('onboarding.import.importing')}
          done={phase === 'analyzing' || phase === 'done'}
          active={phase === 'fetching'}
          current={inserted || fetched}
          total={totalTarget || 200}
          hint={fetchSummary ? fetchingLine(fetchSummary, t) : null}
          sources={sources}
        />
        <Step
          label={t('onboarding.import.hunting')}
          done={phase === 'done'}
          active={phase === 'analyzing'}
          current={analyzeIndex}
          total={analyzeTotal || 200}
          hint={
            phase === 'analyzing' && blundersFound > 0
              ? t('onboarding.import.foundSoFar', { count: blundersFound })
              : phase === 'done' && blundersFound > 0
                ? t('onboarding.import.found', { count: blundersFound })
                : null
          }
        />
      </div>

      {phase === 'done' && blundersFound > 0 && (
        <p className="mt-6 w-full text-center text-text-primary" data-testid="onboarding-celebration">
          {freshBlunderLine(blundersFound, analyzeTotal, blundersFound, t)}
        </p>
      )}

      {phase === 'error' && (
        <div className="mt-6 w-full bg-incorrect/10 border-2 border-incorrect/50 text-incorrect rounded-none p-4 text-sm text-left">
          <div className="font-semibold mb-1">{t('onboarding.somethingWrong')}</div>
          <div className="text-text-primary">{errorMsg ?? t('onboarding.import.syncFailed')}</div>
          <button
            type="button"
            onClick={onEditProfile}
            className="mt-3 text-text-primary underline"
          >
            {t('onboarding.import.checkProfile')}
          </button>
        </div>
      )}

      <div className="mt-8 flex items-center gap-3">
        <button
          type="button"
          onClick={onEditProfile}
          className="btn-outline"
        >
          {t('onboarding.import.editProfile')}
        </button>
        {!first && (
          <button
            type="button"
            onClick={onContinue}
            disabled={phase !== 'done' && blundersFound < 1}
            className="btn-primary"
          >
            {t('onboarding.import.startPlan')}
          </button>
        )}
      </div>
      {phase === 'analyzing' && blundersFound >= 1 && (
        <p className="mt-3 text-xs text-text-primary">
          {t('onboarding.import.moreFuel')}
        </p>
      )}
      <p className="mt-3 text-xs text-text-primary">
        {t('onboarding.import.autoSync')}
      </p>

      <section className="mt-8 w-full text-left" aria-labelledby="commitment-heading">
        <h2 id="commitment-heading" className="heading-md">{t('onboarding.import.commitTitle')}</h2>
        <p className="mt-1 mb-3 text-sm text-text-primary">
          {t('onboarding.import.commitHelp')}
        </p>
        <CommitmentPicker compact />
        <div className="mt-4">
          <OnboardingFeedbackHelp gamesImported={phase === 'analyzing' || phase === 'done'} />
        </div>
      </section>
    </div>
  );
}

export function StepMarker({ done, active }: { done: boolean; active: boolean }) {
  const cls = done ? 'text-correct' : active ? 'text-gold-dark' : 'text-text-primary opacity-50';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden
      className={cls}
    >
      {done ? (
        <path
          d="M5 12.5l4.5 4.5L19 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : active ? (
        <circle cx="12" cy="12" r="6" fill="currentColor" />
      ) : (
        <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
      )}
    </svg>
  );
}

function Step({
  label,
  done,
  active,
  current,
  total,
  hint,
  sources,
}: {
  label: string;
  done: boolean;
  active: boolean;
  current: number;
  total: number;
  hint?: string | null;
  /** Accounts the games come from, each named with its platform's logo. */
  sources?: { platform: PlatformId; username: string }[];
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
        <StepMarker done={done} active={active} />
        <span className="text-text-primary">{label}</span>
        {sources?.map((s) => (
          <span
            key={s.platform}
            className="inline-flex items-center gap-1 text-sm text-text-primary"
            data-testid={`import-source-${s.platform}`}
          >
            <PlatformLogo platform={s.platform} className="h-4 w-4" />
            {s.username}
          </span>
        ))}
        {hint && <span className="text-xs text-text-primary">· {hint}</span>}
      </div>
      <ProgressBar current={done ? total : current} total={total} />
    </div>
  );
}
