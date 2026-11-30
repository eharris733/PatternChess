import { useEffect, useState } from 'react';
import { useT } from '../../i18n/useT';

/** `?deleted=1` (or `apple` when an App Store subscription still renews), set by DeleteAccountSetting. */
export const ACCOUNT_DELETED_PARAM = 'deleted';

function readDeleted(): 'plain' | 'apple' | null {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get(ACCOUNT_DELETED_PARAM);
  return v === 'apple' ? 'apple' : v ? 'plain' : null;
}

/**
 * The landing page's confirmation after /profile deleted the account (the
 * profile page is signed-in only, so the confirmation can't stay there). The
 * query parameter is stripped at once, so a reload or a shared link never
 * shows it again.
 */
export function AccountDeletedNotice() {
  const t = useT();
  const [kind, setKind] = useState(readDeleted);

  useEffect(() => {
    if (!kind) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(ACCOUNT_DELETED_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [kind]);

  if (!kind) return null;
  return (
    <div
      role="status"
      className="mx-auto max-w-3xl mt-4 px-4 py-3 border-2 border-text-primary bg-surface flex flex-wrap items-center justify-between gap-3"
      data-testid="account-deleted-notice"
    >
      <span className="flex flex-col gap-1">
        <span className="font-semibold text-text-primary">{t('profile.delete.doneTitle')}</span>
        <span className="text-sm text-text-primary">
          {kind === 'apple' ? t('profile.delete.doneApple') : t('profile.delete.doneBody')}
        </span>
      </span>
      <button type="button" className="btn-outline h-9 px-4 text-xs" onClick={() => setKind(null)}>
        {t('profile.delete.doneCta')}
      </button>
    </div>
  );
}
