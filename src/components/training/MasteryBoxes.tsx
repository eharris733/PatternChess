import { MasteryDots } from '../MasteryDots';
import { SPACED_REPETITION_DAYS } from '../../models/blunder';
import { useT } from '../../i18n/useT';
import { shortDate } from './PositionSrState';

const DAY_MS = 86_400_000;

/**
 * The four mastery boxes of the position on the board, always first in the
 * panel (2026-12-20): "0/4 mastery", and after the solve the box just earned
 * pops in beside when the position comes back. A practice solve moves
 * nothing, and says so.
 */
export function MasteryBoxes({
  item,
  finished,
  earned = false,
  practiceDueAt = null,
}: {
  item: { cycleNumber: number; nextDrillAt: Date | null };
  /** The position is over (solved or revealed): show when it comes back. */
  finished: boolean;
  /** This solve filled a box. */
  earned?: boolean;
  practiceDueAt?: Date | null;
}) {
  const t = useT();
  const total = SPACED_REPETITION_DAYS.length;
  const days = item.nextDrillAt ? Math.max(1, Math.round((item.nextDrillAt.getTime() - Date.now()) / DAY_MS)) : 1;
  const next = !finished
    ? null
    : practiceDueAt
      ? t('sr.practiced', { date: shortDate(practiceDueAt) })
      : t('sr.comesBack', { count: days });
  return (
    <div className="flex items-center gap-3" data-testid="drill-mastery">
      <MasteryDots cycleNumber={item.cycleNumber} pop={earned} className="shrink-0" />
      <span className="text-sm text-text-primary">
        <span className="font-semibold" data-testid="mastery-count">
          {t('sr.mastery', { done: String(Math.min(total, Math.max(0, item.cycleNumber))), total: String(total) })}
        </span>
        {next && (
          <>
            {/* One line on a phone; the narrow side panel gets a second line. */}
            <span className="lg:hidden"> · </span>
            <span className="lg:block" data-testid={practiceDueAt ? 'sr-practice' : 'mastery-line'}>{next}</span>
          </>
        )}
      </span>
    </div>
  );
}
