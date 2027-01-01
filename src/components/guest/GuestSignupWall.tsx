import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { authService } from '../../services/authService';
import { markGuestLinking } from '../../lib/guestLink';
import { track } from '../../lib/analytics';
import { LichessLogo } from '../icons/PlatformLogos';
import { EmailAuthForm } from '../auth/EmailAuthForm';
import { useT } from '../../i18n/useT';
import { flushTrainingWrites } from '../../state/trainingStore';
import { useGold } from '../../hooks/useGold';

/** The redirect waits this long at most for the last drill writes to land. */
const FLUSH_BEFORE_REDIRECT_MS = 3000;

function flushBeforeRedirect(): Promise<void> {
  return Promise.race([
    flushTrainingWrites().catch(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, FLUSH_BEFORE_REDIRECT_MS)),
  ]).then(() => undefined);
}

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
  /** The guest made their knight just before the wall (KNIGHT_WALL test, src/lib/experiments.ts). */
  knight?: boolean;
  /** The guest's arm of the knight test, for the wall's events. */
  variant?: string;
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
export function GuestSignupWall({ attempted, solved, found, analyzing, final, knight = false, variant, onClose }: Props) {
  const t = useT();
  // The gold these positions earned (the guest's whole balance: a guest has nothing else).
  const gold = useGold().data?.balance ?? 0;
  const [busy, setBusy] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    track('signup_wall_shown', { attempted, solved, found, final, knight, knight_variant: variant });
  }, [attempted, solved, found, final, knight, variant]);

  const signIn = async (provider: 'google' | 'lichess') => {
    setBusy(true);
    setError(null);
    track('signup_wall_clicked', { provider, attempted, solved, knight, knight_variant: variant });
    markGuestLinking({ provider, attempted, solved });
    try {
      // The OAuth redirect unloads the page: let the last drill's writes land
      // first, or the new account's "Positions solved" can read 0.
      await flushBeforeRedirect();
      if (provider === 'google') await authService.signInWithGoogle(NEXT);
      else await authService.signInWithLichess(NEXT);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('login.failed'));
      setBusy(false);
    }
  };

  // What signing up keeps, in the guest's own numbers (2026-12-31 audit: "Save your plan" named nothing).
  const title =
    attempted === 0 ? t('guestWall.title') : knight ? t('guestWall.titleKnight') : t('guestWall.titlePositions', { count: attempted });
  const keepLine =
    attempted === 0
      ? t('guestWall.early')
      : knight
        ? gold > 0
          ? t('guestWall.keepKnight', { count: attempted, gold: String(gold) })
          : t('guestWall.keepKnightNoGold', { count: attempted })
        : gold > 0
          ? t('guestWall.keepPositions', { count: attempted, gold: String(gold) })
          : t('guestWall.keepPositionsNoGold', { count: attempted });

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
        {!emailSent && (
        <>
        <div className="flex flex-col gap-1">
          <h2 id="guest-wall-title" className="heading-lg">
            {title}
          </h2>
          <p className="text-text-primary text-sm" data-testid="guest-wall-found" data-solved={solved}>
            {keepLine}{' '}
            {found > 0
              ? analyzing
                ? t('guestWall.moreSoFar', { count: found })
                : t('guestWall.more', { count: found })
              : t('guestWall.keepGoing')}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <button className="btn-primary" onClick={() => void signIn('google')} disabled={busy} data-testid="guest-wall-google">
            {busy ? t('login.redirecting') : t('login.google')}
          </button>
          <button className="btn-outline gap-2" onClick={() => void signIn('lichess')} disabled={busy} data-testid="guest-wall-lichess">
            <LichessLogo className="h-5 w-5 shrink-0" />
            <span>{busy ? t('login.redirecting') : t('login.lichess')}</span>
          </button>
        </div>
        </>
        )}
        {emailOpen ? (
          <EmailAuthForm
            initialMode="signup"
            next={NEXT}
            sentAsScreen
            onSentChange={setEmailSent}
            onStart={() => {
              track('signup_wall_clicked', { provider: 'email', attempted, solved, knight, knight_variant: variant });
              markGuestLinking({ provider: 'email', attempted, solved });
              void flushBeforeRedirect();
            }}
          />
        ) : (
          <button
            type="button"
            className="btn-outline"
            onClick={() => setEmailOpen(true)}
            disabled={busy}
            data-testid="guest-wall-email"
          >
            {t('guestWall.useEmail')}
          </button>
        )}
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
        {!emailSent && (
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
        )}
      </div>
    </div>
  );
}
