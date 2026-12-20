import clsx from 'clsx';
import { useGoalLine } from '../../hooks/useGoalLine';
import { useT } from '../../i18n/useT';
import { timeControlKey } from '../../lib/timeControlLabel';
import { Skeleton } from '../Skeleton';

/**
 * "Rapid 1742 → 1900 · +22 this week": where the player stands against the
 * target they set in onboarding, as one plain line beside the greeting.
 * Hidden until a rated game is in.
 */
export function GoalLine({ className }: { className?: string }) {
  const t = useT();
  const { line, isPending } = useGoalLine();
  if (isPending) return <Skeleton className={clsx('h-6 w-28', className)} />;
  if (!line) return null;
  const change = line.weekChange;
  return (
    <p className={clsx('flex flex-wrap gap-x-3 text-text-primary', className)} data-testid="goal-line">
      <span>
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
      {change != null && change !== 0 && (
        <span className={clsx('font-mono text-sm tabular-nums', change > 0 && 'font-bold text-correct')} data-testid="goal-week">
          {t('today.goal.week', { change: change > 0 ? `+${change}` : String(change) })}
        </span>
      )}
    </p>
  );
}
