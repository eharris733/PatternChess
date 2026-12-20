import { useState } from 'react';
import { authService } from '../../services/authService';
import { useSupporter } from '../../hooks/useSupporter';
import { ACCOUNT_DELETED_PARAM } from '../landing/AccountDeletedNotice';
import { forgetReturningPlayer } from '../../lib/returningPlayer';
import { useT } from '../../i18n/useT';

/** The word the server wants in `{ confirm }` (functions/api/account/delete.ts); never translated. */
const CONFIRM_WORD = 'DELETE';

interface DeletionResult {
  deleted: boolean;
  stripeCanceled: boolean;
  appleSubscriptionActive: boolean;
}

/**
 * /profile#delete-account: the player deletes their account and everything in
 * it through `POST /api/account/delete` (the same endpoint as the iOS Account
 * sheet; functions/_shared/accountDeletion.ts cancels a billing Stripe
 * subscription first, then the user row cascades). Two steps: open, then type
 * DELETE. Afterwards this browser signs out and lands on `/?deleted=…`, where
 * `AccountDeletedNotice` confirms it (and says an App Store subscription keeps
 * renewing until it's canceled with Apple): /profile is signed-in only, so the
 * confirmation can't stay here.
 */
export function DeleteAccountSetting() {
  const t = useT();
  const { status } = useSupporter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setPending(true);
    setError(null);
    let result: DeletionResult | null = null;
    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ confirm: CONFIRM_WORD }),
      });
      const body = (await res.json().catch(() => null)) as
        | { data?: DeletionResult; error?: { message?: string } }
        | null;
      if (res.ok && body?.data?.deleted) result = body.data;
      else setError(body?.error?.message ?? t('profile.delete.error'));
    } catch {
      setError(t('profile.delete.error'));
    }
    if (!result) {
      setPending(false);
      return;
    }
    // The server already ended every session; clear this browser's cookie and
    // local state too (bounded, like the sign-out button), then leave.
    await Promise.race([
      authService.signOut().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
    forgetReturningPlayer();
    window.location.replace(`/?${ACCOUNT_DELETED_PARAM}=${result.appleSubscriptionActive ? 'apple' : '1'}`);
  };

  return (
    <section id="delete-account" className="card flex flex-col gap-3 scroll-mt-6" data-testid="delete-account">
      <h2 className="heading-md">{t('profile.delete.title')}</h2>
      <p className="text-text-primary text-sm">{t('profile.delete.body')}</p>
      {status?.subscribed && (
        <p className="text-text-primary text-sm" data-testid="delete-account-subscription">
          {t('profile.delete.subscription')}
        </p>
      )}
      {!open ? (
        <button
          type="button"
          className="btn-outline self-start border-incorrect text-incorrect"
          onClick={() => setOpen(true)}
          data-testid="delete-account-open"
        >
          {t('profile.delete.start')}
        </button>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === CONFIRM_WORD && !pending) void remove();
          }}
        >
          <label className="flex flex-col gap-1 text-sm text-text-primary">
            {t('profile.delete.confirmLabel', { word: CONFIRM_WORD })}
            <input
              className="input max-w-xs font-mono"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              data-testid="delete-account-input"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="btn-primary bg-incorrect border-incorrect"
              disabled={typed !== CONFIRM_WORD || pending}
              data-testid="delete-account-confirm"
            >
              {pending ? t('profile.delete.working') : t('profile.delete.confirm')}
            </button>
            <button
              type="button"
              className="btn-outline"
              disabled={pending}
              onClick={() => {
                setOpen(false);
                setTyped('');
                setError(null);
              }}
            >
              {t('profile.delete.cancel')}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="text-incorrect text-sm" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
