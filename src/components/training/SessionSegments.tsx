import clsx from 'clsx';
import { useT } from '../../i18n/useT';

/**
 * One segment per position in the session: green = solved first try, red =
 * missed first try, gold = the one on the board, empty = still to come
 * (2026-12-16 review, item 3). The total is fixed when the session starts.
 */
export function SessionSegments({
  results,
  total = results.length,
  current = false,
  returning = null,
  className,
}: {
  results: readonly boolean[];
  /** Positions in the session (defaults to the ones played). */
  total?: number;
  /** The next segment is the position on the board. */
  current?: boolean;
  /** A missed position back on the board: its segment is the gold one. */
  returning?: number | null;
  className?: string;
}) {
  const t = useT();
  const n = Math.max(total, results.length);
  const solved = results.filter(Boolean).length;
  return (
    <div
      className={clsx('grid gap-[3px]', className)}
      style={{ gridTemplateColumns: `repeat(${Math.max(1, n)}, minmax(0, 1fr))` }}
      role="img"
      aria-label={t('train.segments.aria', { solved, missed: results.length - solved, total: n })}
      data-testid="session-segments"
    >
      {Array.from({ length: n }, (_, i) => {
        const state = i === returning ? 'cur' : i < results.length ? (results[i] ? 'ok' : 'miss') : current && i === results.length ? 'cur' : 'todo';
        return (
          <i
            key={i}
            data-state={state}
            className={clsx(
              'h-2',
              state === 'ok' ? 'bg-correct' : state === 'miss' ? 'bg-incorrect' : state === 'cur' ? 'bg-gold-dark' : 'bg-text-primary/15',
            )}
          />
        );
      })}
    </div>
  );
}
