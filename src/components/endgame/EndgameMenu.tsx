import { useEffect, useRef, useState } from 'react';
import { ClockIcon } from '../icons/ClockIcon';
import { useT } from '../../i18n/useT';
import type { SnoozeDays } from '../training/SnoozeMenu';

/**
 * The play-out's ⋯ menu: back to the list, analyze the position on the
 * game's site, and snooze it for a week or a month (mastery untouched).
 */
export function EndgameMenu({
  onBack,
  externalUrl,
  externalLabel,
  onSnooze,
}: {
  onBack: () => void;
  externalUrl: string | null;
  externalLabel?: string;
  onSnooze: (days: SnoozeDays) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const item = 'flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-text-primary hover:bg-accent/10';
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex h-8 w-8 items-center justify-center border-2 border-text-primary/30 hover:border-text-primary"
        aria-label={t('train.drill.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="endgame-menu"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <circle cx="5" cy="12" r="2" fill="currentColor" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <circle cx="19" cy="12" r="2" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-20 w-56 border-2 border-text-primary bg-surface shadow-card">
          <button type="button" role="menuitem" className={item} onClick={pick(onBack)} data-testid="endgame-menu-back">
            {t('eg.menu.back')}
          </button>
          {externalUrl && (
            <a role="menuitem" className={item} href={externalUrl} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
              {externalLabel ?? t('train.drill.analyze')}
            </a>
          )}
          <button type="button" role="menuitem" className={item} onClick={pick(() => onSnooze(7))} data-testid="snooze-7">
            <ClockIcon className="h-4 w-4" />
            {t('eg.menu.snoozeWeek')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={pick(() => onSnooze(30))} data-testid="snooze-30">
            <ClockIcon className="h-4 w-4" />
            {t('eg.menu.snoozeMonth')}
          </button>
        </div>
      )}
    </div>
  );
}
