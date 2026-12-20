import { useT } from '../../i18n/useT';
import { ProgressLine } from '../today/FactBar';

/**
 * Where a session stands (2026-12-19): its name, a thin bar, and what's LEFT.
 * A missed position stays on the count until it's solved, so the number only
 * goes down and a set of 15 can never look like 18.
 */
export function LeftBar({ left, total }: { left: number; total: number }) {
  const t = useT();
  const done = Math.max(0, total - left);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-label={t('train.bar.left', { count: left })}
      data-testid="session-bar"
      data-done={done}
      data-total={total}
    >
      <ProgressLine pct={total > 0 ? (100 * done) / total : 0} />
    </div>
  );
}
