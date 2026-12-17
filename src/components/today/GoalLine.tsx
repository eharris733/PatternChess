import clsx from 'clsx';
import { useGoalLine } from '../../hooks/useGoalLine';
import { useT } from '../../i18n/useT';
import { timeControlKey } from '../../lib/timeControlLabel';
import { Skeleton } from '../Skeleton';

/**
 * "Rapid 1742 → 1900 · +22 this week": where the player stands against the
 * target they set in onboarding. Replaces the stat strip on Today
 * (2026-12-16 review, item 4). Hidden until a rated game is in.
 */
export function GoalLine({ className }: { className?: string }) {
  const t = useT();
  const { line, isPending } = useGoalLine();
  if (isPending) return <Skeleton className={clsx('h-[50px] w-full', className)} />;
  if (!line) return null;
  const change = line.weekChange;
  return (
    <div
      className={clsx('flex flex-wrap items-center justify-between gap-2 border-2 border-text-primary bg-surface px-4 py-3', className)}
      data-testid="goal-line"
    >
      <span className="text-text-primary">
        {t(timeControlKey(line.tc))}{' '}
        <span className="font-mono font-bold tabular-nums" data-testid="goal-current">{String(line.current)}</span>
        {line.target != null && (
          <>
            {' '}
            <span aria-hidden>→</span>
            <span className="sr-only">{t('today.goal.to')}</span>{' '}
            <span className="font-mono font-bold tabular-nums" data-testid="goal-target">{String(line.target)}</span>
          </>
        )}
      </span>
      {change != null && (
        <span
          className={clsx(
            'border-2 px-2 py-0.5 font-mono text-xs font-bold',
            change > 0 ? 'border-correct text-correct bg-correct/10' : 'border-text-primary/40 text-text-primary',
          )}
          data-testid="goal-week"
        >
          {t('today.goal.week', { change: change > 0 ? `+${change}` : String(change) })}
        </span>
      )}
    </div>
  );
}
