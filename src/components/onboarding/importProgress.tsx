import { useAuth } from '../../auth/useAuth';
import { useSyncStore } from '../../state/syncStore';
import { FIRST_SYNC_GAMES, type ProviderProgress } from '../../services/syncService';
import { fetchingLine, summarizeFetch } from '../../lib/syncProgress';
import { ProgressBar } from '../ProgressBar';
import { PlatformLogo, type PlatformId } from '../icons/PlatformLogos';
import { useT } from '../../i18n/useT';

export type ImportPhase = 'fetching' | 'analyzing' | 'done' | 'error' | 'idle';

function combinedPhase(active: ProviderProgress[]): ImportPhase {
  if (active.length === 0) return 'idle';
  const phases = active.map((p) => p.phase);
  if (phases.includes('error')) return 'error';
  if (phases.includes('fetching') || phases.includes('inserting')) return 'fetching';
  if (phases.includes('analyzing')) return 'analyzing';
  if (phases.every((p) => p === 'done')) return 'done';
  return 'idle';
}

/** The onboarding import, summed over the linked accounts (Lichess and/or Chess.com). */
export function useImportProgress() {
  const { profile } = useAuth();
  const providers = useSyncStore((s) => s.providers);
  const active: ProviderProgress[] = [];
  if (profile?.lichessUsername) active.push(providers.lichess);
  if (profile?.chesscomUsername) active.push(providers.chesscom);

  const sources: { platform: PlatformId; username: string }[] = [
    ...(profile?.lichessUsername ? [{ platform: 'lichess' as const, username: profile.lichessUsername }] : []),
    ...(profile?.chesscomUsername ? [{ platform: 'chesscom' as const, username: profile.chesscomUsername }] : []),
  ];
  const busy = (p: ProviderProgress) => p.phase === 'fetching' || p.phase === 'inserting' || p.phase === 'analyzing';
  return {
    phase: combinedPhase(active),
    /** A first import is still running: /training shows its positions as they land. */
    /** A first import is running at all (games may not have arrived yet). */
    backlogRunning: active.some((p) => p.backlog && busy(p)),
    // Only once games are arriving: a fetch that fails at once never counts.
    firstImport: active.some((p) => p.backlog && busy(p) && (p.fetched > 0 || p.phase !== 'fetching')),
    sources,
    fetched: active.reduce((sum, p) => sum + p.fetched, 0),
    inserted: active.reduce((sum, p) => sum + p.inserted, 0),
    totalTarget: active.reduce((sum, p) => sum + (p.total ?? FIRST_SYNC_GAMES), 0),
    // Live count while the sites send games: "Fetching games… 57 of 100 (3 months back)".
    fetchSummary: summarizeFetch(active),
    analyzeIndex: active.reduce((sum, p) => sum + p.analyzeGameIndex, 0),
    analyzeTotal: active.reduce((sum, p) => sum + p.analyzeGamesTotal, 0),
    blundersFound: active.reduce((sum, p) => sum + p.blundersFound, 0),
    error: active.find((p) => p.error)?.error ?? null,
  };
}

export type ImportProgress = ReturnType<typeof useImportProgress>;

/** Import + analysis progress, pinned above every onboarding step. */
export function ImportProgressHeader({ progress }: { progress: ImportProgress }) {
  const t = useT();
  const { phase, sources, fetched, inserted, totalTarget, fetchSummary, analyzeIndex, analyzeTotal, blundersFound } =
    progress;
  return (
    <div className="w-full space-y-3 bg-surface rounded-none p-4 border-2 border-text-primary shadow-card text-left">
      <ProgressStep
        label={t('onboarding.import.importing')}
        done={phase === 'analyzing' || phase === 'done'}
        active={phase === 'fetching'}
        current={inserted || fetched}
        total={totalTarget || FIRST_SYNC_GAMES}
        hint={fetchSummary ? fetchingLine(fetchSummary, t) : null}
        sources={sources}
      />
      <ProgressStep
        label={t('onboarding.import.hunting')}
        done={phase === 'done'}
        active={phase === 'analyzing'}
        current={analyzeIndex}
        total={analyzeTotal || FIRST_SYNC_GAMES}
        hint={
          phase === 'analyzing' && blundersFound > 0
            ? t('onboarding.import.foundSoFar', { count: blundersFound })
            : phase === 'done' && blundersFound > 0
              ? t('onboarding.import.found', { count: blundersFound })
              : null
        }
      />
    </div>
  );
}

export function StepMarker({ done, active }: { done: boolean; active: boolean }) {
  const cls = done ? 'text-correct' : active ? 'text-gold-dark' : 'text-text-primary opacity-50';
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" aria-hidden className={cls}>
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

function ProgressStep({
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1.5">
        <StepMarker done={done} active={active} />
        <span className="text-sm text-text-primary">{label}</span>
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
