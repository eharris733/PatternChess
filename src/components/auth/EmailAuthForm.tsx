import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { authClient } from '../../lib/authClient';
import { useT } from '../../i18n/useT';
import { captureEvent } from '../../lib/analytics';

export type EmailAuthMode = 'signup' | 'signin';

interface Props {
  /** Which form shows first; the player can switch. */
  initialMode?: EmailAuthMode;
  /** Where the player lands once signed in (also the confirmation link's target). */
  next: string;
  /** Right before a sign-in navigates away, or once a link is on its way (guest linking analytics). */
  onStart?: (mode: EmailAuthMode | 'magic') => void;
  /** Hide the "switch to sign in / create account" toggle (the wall is sign-up first). */
  hideSwitch?: boolean;
  /** Told when "Check your inbox" shows or goes (the wall then shows nothing else). */
  onSentChange?: (sent: boolean) => void;
  /** "Check your inbox" as the whole screen of a dialog (centered, large). */
  sentAsScreen?: boolean;
}

/** sessionStorage hand-off of a typed address to /forgot-password (never in a URL). */
export const AUTH_EMAIL_HANDOFF_KEY = 'pc:auth-email';

/**
 * Email sign-in (2026-12-03, modelled on FindLocal's AuthForm): email +
 * password, with "Forgot password?" and "Email me a sign-in link". A new
 * account gets no session until its address is confirmed (functions/_shared/
 * auth.ts), so sign-up — and a sign-in to an unconfirmed account — ends on
 * "Check your inbox"; the link in the email signs the player in on `next`.
 * Local test mode (AUTH_TEST_MODE=1) skips that step and signs in at once.
 */
/** better-auth's minimum (functions/_shared/auth.ts keeps its default of 8). */
const MIN_PASSWORD = 8;
/** Enough of an address to send a link to; the server has the last word. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailAuthForm({
  initialMode = 'signin',
  next,
  onStart,
  hideSwitch = false,
  onSentChange,
  sentAsScreen = false,
}: Props) {
  const t = useT();
  const [mode, setMode] = useState<EmailAuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSentState] = useState<{ email: string; what: 'verify' | 'magic' } | null>(null);
  const setSent = (v: { email: string; what: 'verify' | 'magic' } | null) => {
    setSentState(v);
    onSentChange?.(v !== null);
  };
  const signup = mode === 'signup';

  const fail = (message: string | undefined) => {
    setError(message || t('emailAuth.failed'));
    setBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim();
    // Checked here, with words (2026-12-31 audit: a guest pressed "Create
    // account" twice and nothing happened; the browser's own bubble for a
    // short password doesn't show everywhere).
    if (!EMAIL_SHAPE.test(address)) return setError(t('emailAuth.badEmail'));
    if (password.length < MIN_PASSWORD) return setError(t('emailAuth.shortPassword', { count: MIN_PASSWORD }));
    setBusy(true);
    setError(null);
    try {
      await send(address);
    } catch (err) {
      // A network failure never leaves the button dead.
      captureEvent('email_auth_failed', { mode, code: 'network' });
      console.warn('[auth] email form failed', err);
      fail(t('emailAuth.failed'));
    }
  };

  const send = async (address: string) => {
    if (signup) {
      onStart?.('signup');
      const res = await authClient.signUp.email({ email: address, password, name: address.split('@')[0], callbackURL: next });
      if (res.error) {
        captureEvent('email_auth_failed', { mode, code: res.error.code ?? String(res.error.status ?? 'unknown') });
        return fail(res.error.message);
      }
      // No session yet: the confirmation link signs them in.
      if (!res.data?.token) {
        setSent({ email: address, what: 'verify' });
        setBusy(false);
        return;
      }
    } else {
      onStart?.('signin');
      const res = await authClient.signIn.email({ email: address, password, callbackURL: next });
      if (res.error) {
        // Right password, unconfirmed address: better-auth just sent a new link.
        if (res.error.code === 'EMAIL_NOT_VERIFIED') {
          setSent({ email: address, what: 'verify' });
          setBusy(false);
          return;
        }
        captureEvent('email_auth_failed', { mode, code: res.error.code ?? String(res.error.status ?? 'unknown') });
        return fail(res.error.status === 401 ? t('emailAuth.wrongPassword') : res.error.message);
      }
    }
    window.location.assign(next);
  };

  const sendMagicLink = async () => {
    const address = email.trim();
    if (!address) return setError(t('emailAuth.emailFirst'));
    setBusy(true);
    setError(null);
    onStart?.('magic');
    const res = await authClient.signIn.magicLink({ email: address, callbackURL: next }).catch(() => null);
    if (!res) return fail(t('emailAuth.failed'));
    if (res.error) return fail(res.error.message);
    setSent({ email: address, what: 'magic' });
    setBusy(false);
  };

  const rememberEmail = () => {
    try {
      sessionStorage.setItem(AUTH_EMAIL_HANDOFF_KEY, email.trim());
    } catch {
      // private mode: the forgot page just starts empty
    }
  };

  if (sent && sentAsScreen) {
    return (
      <div className="flex flex-col items-center gap-3 text-center" role="status" data-testid="email-auth-sent">
        <MailIcon />
        <p className="heading-lg">{t('emailAuth.checkInbox')}</p>
        <p className="text-text-primary">
          {sent.what === 'magic'
            ? t('emailAuth.magicSent', { email: sent.email })
            : t('emailAuth.verifySent', { email: sent.email })}
        </p>
        <button type="button" className="text-sm underline" onClick={() => setSent(null)}>
          {t('emailAuth.useAnother')}
        </button>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-2 text-left" role="status" data-testid="email-auth-sent">
        <p className="label">{t('emailAuth.checkInbox')}</p>
        <p className="text-sm text-text-primary">
          {sent.what === 'magic'
            ? t('emailAuth.magicSent', { email: sent.email })
            : t('emailAuth.verifySent', { email: sent.email })}
        </p>
        <button type="button" className="self-start text-xs underline" onClick={() => setSent(null)}>
          {t('emailAuth.useAnother')}
        </button>
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-2 text-left" onSubmit={(e) => void submit(e)} noValidate data-testid="email-auth-form" data-mode={mode}>
      <label className="flex flex-col gap-1">
        <span className="label">{t('emailAuth.email')}</span>
        <input
          type="email"
          required
          className="input"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          data-testid="email-auth-email"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">{t('emailAuth.password')}</span>
        <span className="relative flex">
          <input
            type={showPassword ? 'text' : 'password'}
            required
            minLength={8}
            className="input w-full pr-16"
            autoComplete={signup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="email-auth-password"
          />
          <button
            type="button"
            className="absolute inset-y-0 right-2 text-xs underline"
            onClick={() => setShowPassword((s) => !s)}
            aria-pressed={showPassword}
          >
            {showPassword ? t('emailAuth.hide') : t('emailAuth.show')}
          </button>
        </span>
        {signup && <span className="text-xs text-text-primary">{t('emailAuth.passwordHint', { count: MIN_PASSWORD })}</span>}
      </label>
      {error && (
        <p role="alert" className="text-incorrect text-sm" data-testid="email-auth-error">
          {error}
        </p>
      )}
      <button type="submit" className="btn-outline" disabled={busy} data-testid="email-auth-submit">
        {signup ? t('emailAuth.createAccount') : t('emailAuth.signIn')}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
        {!signup && (
          <>
            <Link to="/forgot-password" className="underline" onClick={rememberEmail} data-testid="email-auth-forgot">
              {t('emailAuth.forgot')}
            </Link>
            <button type="button" className="underline" onClick={() => void sendMagicLink()} disabled={busy} data-testid="email-auth-magic">
              {t('emailAuth.magic')}
            </button>
          </>
        )}
        {!hideSwitch && (
          <button
            type="button"
            className="underline"
            onClick={() => {
              setMode(signup ? 'signin' : 'signup');
              setError(null);
            }}
            data-testid="email-auth-switch"
          >
            {signup ? t('emailAuth.haveAccount') : t('emailAuth.newAccount')}
          </button>
        )}
      </div>
    </form>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="1" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  );
}
