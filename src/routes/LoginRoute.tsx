import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { authService } from '../services/authService';
import { useAuth } from '../auth/useAuth';
import { BrandLockup } from '../components/BrandLogo';
import { EmailAuthForm } from '../components/auth/EmailAuthForm';
import { useForceDefaultTheme } from '../state/themeStore';
import { useHead } from '../seo/useHead';
import { trackLeadReturn } from '../services/funnelService';
import { readSourceParam, stripWinBackParams } from '../lib/winBack';
import { safeNextPath } from '../lib/nextPath';
import { LichessLogo } from '../components/icons/PlatformLogos';
import { useT, type Translator } from '../i18n/useT';

/** A readable line for better-auth's `?error=` callback codes. */
function oauthErrorMessage(search: string, t: Translator): string | null {
  const code = new URLSearchParams(search).get('error');
  if (!code) return null;
  if (/access_denied|cancel/i.test(code)) return t('login.cancelled');
  // A Google sign-in whose address has an email sign-up that was never
  // confirmed: better-auth won't join them until the address is proven.
  if (/not.linked/i.test(code)) return t('login.notLinked');
  if (/invalid_token|expired/i.test(code)) return t('login.linkExpired');
  return t('login.didNotFinish');
}

/** How long the sign-in page waits for the session check before showing the form anyway. */
const LOGIN_WAIT_MS = 2000;

export function LoginRoute() {
  const { session, loading } = useAuth();
  const t = useT();
  const location = useLocation() as {
    search: string;
    state?: { from?: { pathname: string; search?: string } };
  };
  // Where to go once signed in: `?next=` (e.g. /supporter?checkout=1 from the
  // signed-out supporter page) or the protected page RequireAuth bounced from.
  // Read once so stripping win-back params from the URL can't drop it.
  const [next] = useState<string | null>(
    () =>
      safeNextPath(new URLSearchParams(location.search).get('next')) ??
      safeNextPath(location.state?.from ? location.state.from.pathname + (location.state.from.search ?? '') : null),
  );
  const resumingCheckout = !!next && next.startsWith('/supporter');
  // `?mode=signup` (SIGNUP_PATH): every "Sign up" link. Same buttons, titled for a new account.
  const [signup] = useState(() => new URLSearchParams(location.search).get('mode') === 'signup');
  const [signingIn, setSigningIn] = useState(false);
  // better-auth sends a failed OAuth callback back here as `?error=<code>`.
  const [error, setError] = useState<string | null>(() => oauthErrorMessage(window.location.search, t));
  useForceDefaultTheme();
  // Not prerendered with its own content before this hook existed, so /login
  // used to inherit the landing page's canonical + JSON-LD from the SPA
  // fallback. Keep it out of search: it is a pure sign-in surface.
  useHead({
    title: 'Log in',
    description: 'Sign in to PatternChess with Google, Lichess or email and get your daily chess plan.',
    canonical: '/login',
    robots: 'noindex,follow',
  });

  // Win-back link for leads who already have an account (`/login?src=wb`).
  // Deferred + cancelled on cleanup so StrictMode counts it once.
  useEffect(() => {
    const source = readSourceParam(window.location.search);
    if (!source) return;
    const t = window.setTimeout(() => {
      stripWinBackParams();
      trackLeadReturn(source, null, null);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // The session check usually answers at once; a slow one never hides the page.
  // Once the form shows it stays: signing up re-reads the session, and swapping
  // the form out then lost what it had to say ("Check your inbox").
  const [shown, setShown] = useState(!loading);
  useEffect(() => {
    if (shown) return;
    const id = window.setTimeout(() => setShown(true), loading ? LOGIN_WAIT_MS : 0);
    return () => window.clearTimeout(id);
  }, [loading, shown]);

  if (loading && !shown) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-3 text-text-primary text-sm">
          <BrandLockup size="xl" />
          {t('common.loading')}
        </div>
      </div>
    );
  }

  // A landing guest may sign in here too (its progress moves to the account,
  // functions/_shared/guestMerge.ts); everyone else is already in.
  if (session && !session.user.isGuest) {
    return <Navigate to={next ?? '/dashboard'} replace />;
  }

  const onSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await authService.signInWithGoogle(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('login.failed'));
      setSigningIn(false);
    }
  };

  const onSignInLichess = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await authService.signInWithLichess(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('login.failed'));
      setSigningIn(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg p-6">
      <div className="card w-full max-w-md flex flex-col gap-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <BrandLockup size="xl" />
          {signup ? (
            <h1 className="heading-lg" data-testid="login-signup-title">
              {t('login.signupTitle')}
            </h1>
          ) : (
            <h1 className="sr-only">{t('login.srTitle')}</h1>
          )}
          <p className="text-text-primary text-sm" data-testid="login-lede">
            {resumingCheckout ? t('login.ledeCheckout') : signup ? t('login.signupLede') : t('login.lede')}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <button className="btn-primary" onClick={onSignIn} disabled={signingIn}>
            {signingIn ? t('login.redirecting') : t('login.google')}
          </button>
          <button className="btn-outline gap-2" onClick={onSignInLichess} disabled={signingIn}>
            <LichessLogo className="h-5 w-5 shrink-0" />
            <span>{signingIn ? t('login.redirecting') : t('login.lichess')}</span>
          </button>
        </div>
        <div className="flex items-center gap-3 text-xs text-text-primary" aria-hidden="true">
          <span className="h-px flex-1 bg-text-primary/30" />
          {t('emailAuth.or')}
          <span className="h-px flex-1 bg-text-primary/30" />
        </div>
        {new URLSearchParams(location.search).get('reset') && (
          <p className="text-sm text-text-primary" role="status" data-testid="login-reset-done">
            {t('login.passwordReset')}
          </p>
        )}
        <EmailAuthForm next={next ?? '/dashboard'} initialMode={signup ? 'signup' : undefined} />
        {error && (
          <p role="alert" className="text-incorrect text-sm">
            {error}
          </p>
        )}
        <p className="text-text-secondary text-xs">
          {t('login.privacy')}
        </p>
        <p className="text-text-secondary text-xs">
          {t.rich('login.agree', {
            terms: (
              <Link to="/terms" className="underline hover:text-text-primary">
                {t('login.terms')}
              </Link>
            ),
            privacy: (
              <Link to="/privacy" className="underline hover:text-text-primary">
                {t('login.privacyPolicy')}
              </Link>
            ),
          })}
        </p>
      </div>
    </main>
  );
}
