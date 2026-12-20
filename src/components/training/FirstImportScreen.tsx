import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { endGuest } from '../../services/guestService';
import { ScanBoard } from '../onboarding/ScanBoard';
import type { ImportProgress } from '../onboarding/importProgress';
import { fetchingLine } from '../../lib/syncProgress';
import { useT } from '../../i18n/useT';
import { useAutoModalTurn } from '../../state/autoModalStore';
import { importEveryGame } from '../../state/syncStore';
import { ALL_TIME_CONTROLS } from '../../services/chessApiService';

/**
 * /training while a new player's first import runs (2026-12-03): replaces the
 * old onboarding steps. One screen, no scrolling on a phone: the scan board
 * flashing positions from their own games, and one progress line. The first
 * position starts on its own (src/lib/firstPosition.ts); `more` is the same
 * screen after the found positions ran out while games are still checked.
 */
export function FirstImportScreen({
  progress,
  more = false,
  nothingFound = false,
}: {
  progress: ImportProgress;
  more?: boolean;
  /** The import is over and left no position: say so, with a way on (an empty board sat here before, 2026-12-19). */
  nothingFound?: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { user } = useAuth();
  // This screen is the visit's one auto surface: no reward reveal on top of it.
  useAutoModalTurn('onboarding', true);
  const { phase, fetchSummary, analyzeIndex, analyzeTotal, blundersFound } = progress;
  const analyzing = phase === 'analyzing';
  const line =
    phase === 'fetching' && fetchSummary
      ? fetchingLine(fetchSummary, t)
      : analyzing
        ? t('train.firstImport.checked', { at: String(Math.min(analyzeIndex + 1, analyzeTotal)), total: String(analyzeTotal) })
        : null;

  if (nothingFound && phase !== 'error') return <NothingFound checked={analyzeIndex} />;

  return (
    <div className="max-w-md mx-auto flex flex-col items-center gap-3 text-center" data-testid="first-import">
      <h1 className="heading-lg">{more ? t('train.firstImport.more') : t('train.firstImport.title')}</h1>
      {phase !== 'error' && <ScanBoard active={phase === 'fetching' || analyzing} />}
      <p className="text-sm text-text-primary" aria-live="polite" data-testid="first-import-progress">
        {line}
        {line && blundersFound > 0 ? ' · ' : ''}
        {blundersFound > 0 ? t('onboarding.import.foundSoFar', { count: blundersFound }) : ''}
      </p>
      {phase === 'error' && (
        <div className="w-full border-2 border-incorrect/50 bg-incorrect/10 p-3 text-sm text-left" data-testid="first-import-error">
          <p className="text-text-primary">{progress.error ?? t('onboarding.import.syncFailed')}</p>
          <button
            type="button"
            className="mt-2 underline text-text-primary"
            onClick={() => (user?.isGuest ? void endGuest().then(() => navigate('/')) : navigate('/profile'))}
          >
            {user?.isGuest ? t('train.firstImport.tryAnother') : t('onboarding.import.checkProfile')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The first import finished with nothing to train: check every game, or use another account. */
function NothingFound({ checked }: { checked: number }) {
  const t = useT();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const username = profile?.lichessUsername ?? profile?.chesscomUsername ?? '';
  const everyGame =
    !!profile && !profile.preferredRatedOnly && ALL_TIME_CONTROLS.every((tc) => profile.preferredTimeControls.includes(tc));
  const again = () => {
    if (!profile || busy) return;
    setBusy(true);
    void importEveryGame(profile).finally(() => setBusy(false));
  };
  return (
    <div className="max-w-md mx-auto card p-6 flex flex-col gap-4 text-center" data-testid="first-import-empty">
      <h1 className="heading-lg">{t('train.firstImport.none.title')}</h1>
      <p className="text-text-primary">
        {checked > 0
          ? t('train.firstImport.none.checked', { count: checked })
          : t(everyGame ? 'train.firstImport.none.noGames' : 'train.firstImport.none.noGamesPicked', { username })}
      </p>
      <button type="button" className="btn-primary" disabled={busy} onClick={again} data-testid="first-import-all">
        {everyGame ? t('train.firstImport.none.again') : t('train.firstImport.none.all')}
      </button>
      {/* A guest has "Use another username" right under this card. */}
      {!user?.isGuest && (
        <button type="button" className="text-sm underline" onClick={() => navigate('/dashboard')}>
          {t('train.complete.backToDashboard')}
        </button>
      )}
    </div>
  );
}
