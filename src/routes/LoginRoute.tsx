import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { authService } from '../services/authService';
import { useAuth } from '../auth/useAuth';
import { BrandLockup } from '../components/BrandLogo';
import { DevSignInForm } from '../components/DevSignInForm';
import { useForceDefaultTheme } from '../state/themeStore';
import { useHead } from '../seo/useHead';
import { trackLeadReturn } from '../services/funnelService';
import { readSourceParam, stripWinBackParams } from '../lib/winBack';
import { safeNextPath } from '../lib/nextPath';
import { ChesscomLogo, LichessLogo } from '../components/icons/PlatformLogos';
import { readDemoUser } from '../lib/demoUser';
import { useT, type Translator } from '../i18n/useT';

/** A readable line for better-auth's `?error=` callback codes. */
function oauthErrorMessage(search: string, t: Translator): string | null {
  const code = new URLSearchParams(search).get('error');
  if (!code) return null;
  if (/access_denied|cancel/i.test(code)) return t('login.cancelled');
  return t('login.didNotFinish');
}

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
  const [signingIn, setSigningIn] = useState(false);
  // The landing demo's username, when there was one: Chess.com players get a
  // line naming it, since there is no "Continue with Chess.com" (2026-12-01:
  // Chess.com demo users left /login within seconds without clicking).
  const [demoUser] = useState(readDemoUser);
  // better-auth sends a failed OAuth callback back here as `?error=<code>`.
  const [error, setError] = useState<string | null>(() => oauthErrorMessage(window.location.search, t));
  useForceDefaultTheme();
  // Not prerendered with its own content before this hook existed, so /login
  // used to inherit the landing page's canonical + JSON-LD from the SPA
  // fallback. Keep it out of search: it is a pure sign-in surface.
  useHead({
    title: 'Log in',
    description: 'Sign in to PatternChess with Google or Lichess and get your daily chess plan.',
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

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-text-secondary text-sm">{t('common.loading')}</div>
      </div>
    );
  }

  if (session) {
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
          <h1 className="sr-only">{t('login.srTitle')}</h1>
          <BrandLockup size="xl" />
          <p className="text-text-primary text-sm" data-testid="login-lede">
            {resumingCheckout ? t('login.ledeCheckout') : t('login.lede')}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <button className="btn-primary" onClick={onSignIn} disabled={signingIn}>
            {signingIn ? t('login.redirecting') : t('login.google')}
          </button>
          <p className="-mt-1 text-xs text-text-primary" data-testid="google-email-notice">
            {t('login.googleNotice')}
          </p>
          <button className="btn-outline gap-2" onClick={onSignInLichess} disabled={signingIn}>
            <LichessLogo className="h-5 w-5 shrink-0" />
            <span>{signingIn ? t('login.redirecting') : t('login.lichess')}</span>
          </button>
          <p
            className="flex items-start gap-2 text-left text-sm text-text-primary border-2 border-text-primary/20 p-3"
            data-testid="login-chesscom-note"
          >
            <ChesscomLogo className="h-5 w-5 shrink-0 mt-0.5" />
            <span>
              {demoUser?.platform === 'chesscom'
                ? t('login.chesscomNoteNamed', { username: demoUser.username })
                : t('login.chesscomNote')}
            </span>
          </p>
        </div>
        {import.meta.env.DEV && <DevSignInForm />}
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
