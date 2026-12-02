import { useEffect, useState } from 'react';
import { ClockIcon } from '../icons/ClockIcon';
import { useT } from '../../i18n/useT';

export type SnoozeDays = 7 | 30;

export interface SnoozeOutcome {
  ok: boolean;
  until?: Date;
  error?: string;
}

function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * "Snooze" for a tough position: a week or a month out of the due queue, with
 * its mastery left where it is. Shared by /training and /endgames; the caller
 * does the write (`onSnooze`) and moves on to the next position.
 */
export function SnoozeMenu({
  onSnooze,
  disabled = false,
  className,
}: {
  onSnooze: (days: SnoozeDays) => Promise<SnoozeOutcome>;
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snoozedUntil, setSnoozedUntil] = useState<Date | null>(null);

  // The confirmation stays a few seconds, over the next position.
  useEffect(() => {
    if (!snoozedUntil) return;
    const id = window.setTimeout(() => setSnoozedUntil(null), 4000);
    return () => window.clearTimeout(id);
  }, [snoozedUntil]);

  const pick = async (days: SnoozeDays) => {
    setBusy(true);
    setError(null);
    try {
      const res = await onSnooze(days);
      if (res.ok) {
        setOpen(false);
        setSnoozedUntil(res.until ?? null);
      } else {
        setError(res.error ?? t('train.snoozeFailed'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={className} data-testid="snooze-menu">
      {open ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('train.snooze')}>
          <span className="text-xs text-text-primary">{t('train.snoozeFor')}</span>
          <button
            type="button"
            className="btn-outline text-xs"
            disabled={busy}
            onClick={() => void pick(7)}
            data-testid="snooze-7"
          >
            {t('train.snoozeWeek')}
          </button>
          <button
            type="button"
            className="btn-outline text-xs"
            disabled={busy}
            onClick={() => void pick(30)}
            data-testid="snooze-30"
          >
            {t('train.snoozeMonth')}
          </button>
          <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn-ghost text-xs inline-flex items-center justify-center gap-1.5 text-text-primary hover:text-text-primary"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
          disabled={disabled}
          data-testid="snooze-open"
        >
          <ClockIcon className="h-3.5 w-3.5" />
          {t('train.snooze')}
        </button>
      )}
      {error && <p className="text-xs text-incorrect mt-1">{error}</p>}
      {snoozedUntil && !open && (
        <p className="text-xs text-text-primary mt-1" role="status" data-testid="snoozed-until">
          {t('train.snoozedUntil', { date: shortDate(snoozedUntil) })}
        </p>
      )}
    </div>
  );
}
