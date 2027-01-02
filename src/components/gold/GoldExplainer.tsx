import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';

/**
 * The gold chip's first tap says what gold is (walkthrough F10): a new player
 * has gold before anything has told them about it. Later taps go straight to
 * the armory. Remembered per user in localStorage.
 */
const key = (uid: string) => `pc:gold-explained:${uid}`;

function explained(uid: string): boolean {
  try {
    return localStorage.getItem(key(uid)) === '1';
  } catch {
    return true;
  }
}

const useGoldExplainer = create<{ open: boolean; uid: string | null }>(() => ({ open: false, uid: null }));

/** onClick for a link around the gold chip: the first tap opens the explainer instead of navigating. */
export function goldChipClick(uid: string | null | undefined) {
  return (e: MouseEvent) => {
    if (!uid || explained(uid)) return;
    e.preventDefault();
    useGoldExplainer.setState({ open: true, uid });
  };
}

export function GoldExplainerHost({ armoryHref }: { armoryHref: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { open, uid } = useGoldExplainer();
  if (!open) return null;
  const close = (go: boolean) => {
    try {
      if (uid) localStorage.setItem(key(uid), '1');
    } catch {
      /* private mode: it shows again next time */
    }
    useGoldExplainer.setState({ open: false });
    if (go) navigate(armoryHref);
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => close(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gold-explainer-title"
        data-testid="gold-explainer"
        className="card w-[min(92vw,26rem)] flex flex-col gap-3 border-gold-dark shadow-[4px_4px_0_rgb(var(--text-primary))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <CoinIcon className="h-7 w-7 shrink-0" />
          <h2 id="gold-explainer-title" className="heading-md">
            {t('gold.explain.title')}
          </h2>
        </div>
        <p className="text-sm text-text-primary">{t('gold.explain.earn')}</p>
        <p className="text-sm text-text-primary">{t('gold.explain.spend')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost text-sm" onClick={() => close(false)} data-testid="gold-explainer-ok">
            {t('gold.ok')}
          </button>
          <button type="button" className="btn-primary text-sm" onClick={() => close(true)} data-testid="gold-explainer-armory">
            {t('gold.explain.armory')}
          </button>
        </div>
      </div>
    </div>
  );
}
