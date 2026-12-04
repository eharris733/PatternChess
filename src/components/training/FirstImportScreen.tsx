import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { endGuest } from '../../services/guestService';
import { ScanBoard } from '../onboarding/ScanBoard';
import type { ImportProgress } from '../onboarding/importProgress';
import { fetchingLine } from '../../lib/syncProgress';
import { useT } from '../../i18n/useT';
import { useAutoModalTurn } from '../../state/autoModalStore';

/**
 * /training while a new player's first import runs (2026-12-03): replaces the
 * old onboarding steps. One screen, no scrolling on a phone: the scan board
 * flashing positions from their own games, and one progress line. The first
 * position starts on its own (src/lib/firstPosition.ts); `more` is the same
 * screen after the found positions ran out while games are still checked.
 */
export function FirstImportScreen({ progress, more = false }: { progress: ImportProgress; more?: boolean }) {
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

  return (
    <div className="max-w-md mx-auto flex flex-col items-center gap-3 text-center" data-testid="first-import">
      <h1 className="heading-lg">{more ? t('train.firstImport.more') : t('train.firstImport.title')}</h1>
      <ScanBoard active={phase === 'fetching' || analyzing} />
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
