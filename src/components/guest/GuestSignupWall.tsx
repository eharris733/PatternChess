import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { authService } from '../../services/authService';
import { markGuestLinking } from '../../lib/guestLink';
import { track } from '../../lib/analytics';
import { LichessLogo } from '../icons/PlatformLogos';
import { EmailAuthForm } from '../auth/EmailAuthForm';
import { useT } from '../../i18n/useT';

/** Where a guest lands after signing up: straight back into training. */
const NEXT = '/training';

interface Props {
  attempted: number;
  solved: number;
  /** More positions waiting in their games (live while analysis runs). */
  found: number;
  /** Still checking games: "so far". */
  analyzing: boolean;
  /** The 5 are done (no way back) vs opened early from "Save progress". */
  final: boolean;
  onClose?: () => void;
}

/**
 * The guest sign-up wall (2026-12-03): after GUEST_FREE_POSITIONS a guest
 * signs in to keep going; everything they did moves to the account
 * (functions/_shared/guestMerge.ts) and the OAuth callback lands back on
 * /training. Email sign-up (EmailAuthForm) confirms the address first; the
 * guest is parked under it and joins the account on the link's sign-in, in
 * whatever browser opens it (functions/_shared/authEmail.ts). One screen on a phone (a bottom sheet), a card on desktop. No
 * skip once the free positions are used (`final`).
 */
export function GuestSignupWall({ attempted, solved, found, analyzing, final, onClose }: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    track('signup_wall_shown', { attempted, solved, found, final });
  }, [attempted, solved, found, final]);

  const signIn = async (provider: 'google' | 'lichess') => {
    setBusy(true);
    setError(null);
    track('signup_wall_clicked', { provider, attempted, solved });
    markGuestLinking({ provider, attempted, solved });
    try {
      if (provider === 'google') await authService.signInWithGoogle(NEXT);
      else await authService.signInWithLichess(NEXT);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('login.failed'));
      setBusy(false);
    }
  };

  const headline =
    attempted > 0 ? t('guestWall.solved', { solved: String(solved), attempted: String(attempted) }) : t('guestWall.early');

  return (
    <div
      className={clsx(
        'fixed inset-0 z-50 flex items-end justify-center sm:items-center',
        final ? 'bg-bg/95' : 'bg-text-primary/40 backdrop-blur-sm',
      )}
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-wall-title"
      data-testid="guest-wall"
    >
      {!final && onClose && (
        <button type="button" className="absolute inset-0" aria-label={t('common.close')} onClick={onClose} />
      )}
      <div className="relative w-full sm:max-w-md bg-surface border-2 border-text-primary shadow-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col gap-4 text-center max-h-dvh overflow-y-auto">
        <div className="flex flex-col gap-1">
          <h2 id="guest-wall-title" className="heading-lg">
            {headline}
          </h2>
          <p className="text-text-primary text-sm" data-testid="guest-wall-found">
            {found > 0
              ? analyzing
                ? t('guestWall.moreSoFar', { count: found })
                : t('guestWall.more', { count: found })
              : t('guestWall.keepGoing')}
          </p>
        </div>
        <p className="text-text-primary text-sm font-semibold">{t('guestWall.saveTitle')}</p>
        <div className="flex flex-col gap-3">
          <button className="btn-primary" onClick={() => void signIn('google')} disabled={busy} data-testid="guest-wall-google">
            {busy ? t('login.redirecting') : t('login.google')}
          </button>
          <button className="btn-outline gap-2" onClick={() => void signIn('lichess')} disabled={busy} data-testid="guest-wall-lichess">
            <LichessLogo className="h-5 w-5 shrink-0" />
            <span>{busy ? t('login.redirecting') : t('login.lichess')}</span>
          </button>
        </div>
        <div className="flex items-center gap-3 text-xs text-text-primary" aria-hidden="true">
          <span className="h-px flex-1 bg-text-primary/30" />
          {t('emailAuth.or')}
          <span className="h-px flex-1 bg-text-primary/30" />
        </div>
        <EmailAuthForm
          initialMode="signup"
          next={NEXT}
          onStart={() => {
            track('signup_wall_clicked', { provider: 'email', attempted, solved });
            markGuestLinking({ provider: 'email', attempted, solved });
          }}
        />
        {error && (
          <p role="alert" className="text-incorrect text-sm">
            {error}
          </p>
        )}
        {!final && onClose && (
          <button type="button" className="self-center text-xs underline" onClick={onClose} data-testid="guest-wall-close">
            {t('guestWall.notYet')}
          </button>
        )}
        <p className="text-xs text-text-primary">
          {t.rich('login.agree', {
            terms: (
              <Link to="/terms" className="underline">
                {t('login.terms')}
              </Link>
            ),
            privacy: (
              <Link to="/privacy" className="underline">
                {t('login.privacyPolicy')}
              </Link>
            ),
          })}
        </p>
      </div>
    </div>
  );
}
