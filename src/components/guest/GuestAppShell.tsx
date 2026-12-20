import { ReactNode, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLockup, BrandMark } from '../BrandLogo';
import { ErrorBoundary } from '../ErrorBoundary';
import { GuestSignupWall } from './GuestSignupWall';
import { useTrainingStore } from '../../state/trainingStore';
import { useGuestWallStore } from '../../state/guestWallStore';
import { GUEST_FREE_POSITIONS } from '../../lib/dailyLimit';
import { endGuest } from '../../services/guestService';
import { installSoundUnlock } from '../../lib/sounds';
import { useT } from '../../i18n/useT';

/**
 * The frame for a landing guest (2026-12-03) instead of the app sidebar: they
 * can only train (and play the free bots) until they sign up, so the header
 * holds just the brand, their "2 / 5" progress, "Save progress" (opens the
 * sign-up wall early) and "Not you?" (drops the guest, back to the landing
 * page). Tight padding on phones so the board gets the width.
 */
export function GuestAppShell({ children }: { children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const wallOpen = useGuestWallStore((s) => s.open);
  const closeWall = useGuestWallStore((s) => s.closeWall);
  const openWall = useGuestWallStore((s) => s.openWall);
  const used = useTrainingStore((s) => guestPositionsUsed(s.dailyCap, s.goalAttempted));
  const solved = useTrainingStore((s) =>
    guestPositionsSolved(guestPositionsUsed(s.dailyCap, s.goalAttempted), s.correctBefore, s.goalCorrect),
  );
  const queued = useTrainingStore((s) => s.blunders.length - s.currentIndex - 1);

  useEffect(() => {
    installSoundUnlock();
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text-primary" data-testid="guest-app-shell">
      <header className="shrink-0 h-14 border-b-2 border-text-primary bg-surface flex items-center gap-2 px-2 sm:px-4">
        <Link to="/" aria-label="PatternChess" className="shrink-0">
          {/* A narrow phone keeps the mark only, so the button stays on one line. */}
          <span className="hidden min-[420px]:block">
            <BrandLockup size="md" />
          </span>
          <BrandMark className="h-9 w-9 min-[420px]:hidden" />
        </Link>
        <span
          className="ml-auto font-mono text-xs uppercase tracking-tight border-2 border-text-primary px-2 py-0.5"
          data-testid="guest-progress"
          aria-label={t('guest.progressLabel', { used: String(used), total: String(GUEST_FREE_POSITIONS) })}
        >
          {used}/{GUEST_FREE_POSITIONS}
        </span>
        <button type="button" className="btn-primary !px-3 !py-1.5 text-xs whitespace-nowrap" onClick={openWall} data-testid="guest-save">
          {t('guest.save')}
        </button>
      </header>
      <main id="main" className="min-w-0 flex-1 [--shell-chrome:3.5rem]">
        <div className="mx-auto max-w-[1400px] px-2 pt-2 pb-4 sm:p-6 lg:p-10 lg:has-[.drill-grid]:p-6">
          <ErrorBoundary>{children}</ErrorBoundary>
          {/* On a phone the drill fills the window: "Not you?" is in its menu. */}
          <p className="mt-6 text-center text-xs text-text-primary max-lg:[.drill-grid~&]:hidden">
            <button
              type="button"
              className="underline"
              onClick={() => void endGuest().then(() => navigate('/'))}
              data-testid="guest-not-you"
            >
              {t('guest.notYou')}
            </button>
          </p>
        </div>
      </main>
      {wallOpen && (
        <GuestSignupWall
          attempted={used}
          solved={solved}
          found={Math.max(0, queued)}
          analyzing={false}
          final={false}
          onClose={closeWall}
        />
      )}
    </div>
  );
}

/** Positions this guest used: the cap set at session start says how many came before it. */
export function guestPositionsUsed(dailyCap: number | null, goalAttempted: number): number {
  const before = dailyCap == null ? 0 : Math.max(0, GUEST_FREE_POSITIONS - dailyCap);
  return Math.min(GUEST_FREE_POSITIONS, before + goalAttempted);
}

/** Of those, solved: today's earlier sessions (server count at session start) plus this one. */
export function guestPositionsSolved(used: number, correctBefore: number, goalCorrect: number): number {
  return Math.min(used, correctBefore + goalCorrect);
}
