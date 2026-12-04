import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BrandLockup } from '../components/BrandLogo';
import { authClient } from '../lib/authClient';
import { useT } from '../i18n/useT';

/**
 * /reset-password?token=… (2026-12-03): where the reset email lands (through
 * better-auth's /api/auth/reset-password/:token, which adds `?error=` when the
 * link is spent or expired). Saving signs every other session out; then log in.
 */
export function ResetPasswordRoute() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const invalid = !token || params.get('error') !== null;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await authClient.resetPassword({ newPassword: password, token });
    if (res.error) {
      setBusy(false);
      return setError(res.error.message || t('reset.invalid'));
    }
    navigate('/login?reset=1', { replace: true });
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg p-6">
      <div className="card w-full max-w-md flex flex-col gap-5">
        <BrandLockup size="lg" />
        <h1 className="heading-lg">{t('reset.title')}</h1>
        {invalid ? (
          <p className="text-sm text-text-primary" data-testid="reset-invalid">
            {t.rich('reset.expired', { again: <Link to="/forgot-password" className="underline">{t('reset.again')}</Link> })}
          </p>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)} data-testid="reset-form">
            <label className="flex flex-col gap-1">
              <span className="label">{t('reset.newPassword')}</span>
              <input
                type="password"
                required
                minLength={8}
                className="input"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-incorrect text-sm">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary" disabled={busy}>
              {t('reset.save')}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
