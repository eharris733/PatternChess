import { useEffect, useState } from 'react';
import { useT } from '../../i18n/useT';

/** Per browser: the tip shows over the first opening drill only. */
const KEY = 'pc:opening-drill-tip';

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === 'done';
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(KEY, 'done');
  } catch {
    // nothing to remember
  }
}

/**
 * "Openings work like blunders, except any good book move counts." Once,
 * over the first opening drill (2026-12-16 review, item 6). It sits in the
 * drill panel, so it never covers the board.
 */
export function OpeningDrillTip({ active }: { active: boolean }) {
  const t = useT();
  const [pending] = useState(() => !seen());
  const [closed, setClosed] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!pending) return;
    if (active) {
      markSeen();
      setShown(true);
    } else if (shown) {
      // Answered (or skipped): the tip belongs to that first drill only.
      setClosed(true);
    }
  }, [pending, active, shown]);
  if (!pending || closed || !active) return null;
  return (
    <div
      className="flex items-center gap-3 border-2 border-gold-dark bg-surface px-3 py-2"
      role="status"
      data-testid="opening-drill-tip"
    >
      <p className="flex-1 text-sm text-text-primary">{t('train.opening.tip')}</p>
      <button
        type="button"
        className="btn-outline h-8 px-3 text-xs shrink-0"
        onClick={() => setClosed(true)}
        data-testid="opening-drill-tip-ok"
      >
        {t('walk.gotIt')}
      </button>
    </div>
  );
}
