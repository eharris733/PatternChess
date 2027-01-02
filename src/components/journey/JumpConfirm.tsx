import { useState } from 'react';
import { useT } from '../../i18n/useT';
import { CoinIcon } from '../icons/CoinIcon';

/**
 * The first paid jump asks before spending (walkthrough P6, 2027-01-02):
 * "Don't ask again" comes ticked, so it asks once; after that a tap on a
 * square or its Jump button jumps at once. Kept per browser and account.
 */
const key = (uid: string) => `pc:jump-confirm-off:${uid}`;

export function jumpConfirmOff(uid: string | null | undefined): boolean {
  if (!uid) return false;
  try {
    return localStorage.getItem(key(uid)) === '1';
  } catch {
    return false;
  }
}

export function JumpConfirm({
  uid,
  square,
  prize,
  cost,
  onJump,
  onCancel,
}: {
  uid: string | null | undefined;
  square: string;
  prize: string;
  cost: number;
  onJump: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [dontAsk, setDontAsk] = useState(true);
  const jump = () => {
    if (dontAsk && uid) {
      try {
        localStorage.setItem(key(uid), '1');
      } catch {
        /* private mode: it asks again next time */
      }
    }
    onJump();
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="jump-confirm-title"
        data-testid="jump-confirm"
        className="card flex w-[min(92vw,24rem)] flex-col gap-3 shadow-[4px_4px_0_rgb(var(--text-primary))]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="jump-confirm-title" className="heading-md">
          {t('journey.confirm.title', { square })}
        </h2>
        <p className="flex items-center gap-1.5 text-sm text-text-primary">
          <span className="min-w-0">{t('journey.confirm.body', { prize })}</span>
          <span className="inline-flex shrink-0 items-center gap-1 font-mono font-bold tabular-nums">
            <CoinIcon className="h-4 w-4" />
            {cost}
          </span>
        </p>
        <label className="flex items-center gap-2 text-sm text-text-primary">
          <input type="checkbox" className="h-4 w-4 accent-gold-dark" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} data-testid="jump-confirm-dontask" />
          {t('journey.confirm.dontAsk')}
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost text-sm" onClick={onCancel} data-testid="jump-confirm-cancel">
            {t('journey.confirm.cancel')}
          </button>
          <button type="button" className="btn-primary text-sm" onClick={jump} autoFocus data-testid="jump-confirm-go">
            {t('journey.btn.go')}
          </button>
        </div>
      </div>
    </div>
  );
}
