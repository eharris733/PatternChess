import { useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { useT } from '../i18n/useT';

/** Signed in, but the account won't load after the automatic retries: say so, with a way out. */
export function AccountLoadError() {
  const t = useT();
  const { user, retryAccount, signOut } = useAuth();
  const [signOutFailed, setSignOutFailed] = useState(false);
  return (
    <section className="card max-w-md mx-auto mt-6 flex flex-col gap-4" role="alert" data-testid="account-load-error">
      <h1 className="heading-lg">{t('account.error.title')}</h1>
      <p className="text-text-primary">{t('account.error.body')}</p>
      <button type="button" className="btn-primary" onClick={retryAccount} data-testid="account-retry">
        {t('common.tryAgain')}
      </button>
      {user && !user.isGuest && (
        <button
          type="button"
          className="btn-outline"
          onClick={() => {
            setSignOutFailed(false);
            void signOut().catch(() => setSignOutFailed(true));
          }}
        >
          {t('profile.signOut')}
        </button>
      )}
      {signOutFailed && <p className="text-sm text-incorrect">{t('account.error.signOut')}</p>}
    </section>
  );
}
