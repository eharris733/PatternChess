import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BrandLockup } from '../components/BrandLogo';
import { BackLink } from '../components/BackLink';
import { AUTH_EMAIL_HANDOFF_KEY } from '../components/auth/EmailAuthForm';
import { authClient } from '../lib/authClient';
import { useT } from '../i18n/useT';

function handedOverEmail(): string {
  try {
    return sessionStorage.getItem(AUTH_EMAIL_HANDOFF_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * /forgot-password (2026-12-03): better-auth emails a reset link that lands on
 * /reset-password. The answer is the same whether or not the address has an
 * account, so it never confirms one exists.
 */
export function ForgotPasswordRoute() {
  const t = useT();
  const [email, setEmail] = useState(handedOverEmail);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const address = email.trim();
    const res = await authClient.requestPasswordReset({ email: address, redirectTo: '/reset-password' });
    setBusy(false);
    if (res.error) return setError(res.error.message || t('emailAuth.failed'));
    setSentTo(address);
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg p-6">
      <div className="card w-full max-w-md flex flex-col gap-5">
        <BackLink to="/login" label={t('forgot.back')} />
        <BrandLockup size="lg" />
        <h1 className="heading-lg">{t('forgot.title')}</h1>
        {sentTo ? (
          <p className="text-sm text-text-primary" role="status" data-testid="forgot-sent">
            {t('forgot.sent', { email: sentTo })}
          </p>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)} data-testid="forgot-form">
            <p className="text-sm text-text-primary">{t('forgot.lede')}</p>
            <label className="flex flex-col gap-1">
              <span className="label">{t('emailAuth.email')}</span>
              <input type="email" required className="input" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {error && (
              <p role="alert" className="text-incorrect text-sm">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary" disabled={busy}>
              {t('forgot.submit')}
            </button>
          </form>
        )}
        <p className="text-xs text-text-primary">
          {t.rich('forgot.otherWays', { login: <Link to="/login" className="underline">{t('forgot.loginLink')}</Link> })}
        </p>
      </div>
    </main>
  );
}
