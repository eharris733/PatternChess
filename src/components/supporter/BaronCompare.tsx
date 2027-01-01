import clsx from 'clsx';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { FREE_MAX_POSITIONS } from '../../lib/dailyGoal';

/** Free vs Baron, row by row: what the money changes. `short` cells are the phone/sheet wording. */
const ROWS: { label: MessageKey; labelShort?: MessageKey; free: MessageKey; freeShort: MessageKey; baron: MessageKey; baronShort: MessageKey }[] = [
  {
    label: 'baron.compare.training',
    labelShort: 'baron.compare.trainingShort',
    free: 'baron.compare.trainingFree',
    freeShort: 'baron.compare.trainingFreeShort',
    baron: 'baron.compare.trainingBaron',
    baronShort: 'baron.compare.trainingBaronShort',
  },
  {
    label: 'baron.compare.gold',
    free: 'baron.compare.goldFree',
    freeShort: 'baron.compare.goldFree',
    baron: 'baron.compare.goldBaron',
    baronShort: 'baron.compare.goldBaronShort',
  },
  {
    label: 'baron.compare.journey',
    free: 'baron.compare.journeyFree',
    freeShort: 'baron.compare.journeyFree',
    baron: 'baron.compare.journeyBaron',
    baronShort: 'baron.compare.journeyBaronShort',
  },
  {
    label: 'baron.compare.courses',
    free: 'baron.compare.coursesFree',
    freeShort: 'baron.compare.coursesFree',
    baron: 'baron.compare.coursesBaron',
    baronShort: 'baron.compare.coursesBaron',
  },
  {
    label: 'baron.compare.look',
    free: 'baron.compare.lookFree',
    freeShort: 'baron.compare.lookFree',
    baron: 'baron.compare.lookBaron',
    baronShort: 'baron.compare.lookBaronShort',
  },
];

const CELL = 'h-9 whitespace-nowrap px-3 text-left align-middle';

/**
 * Free vs Baron as one boxed table, the Baron column tinted gold. `short`
 * always uses the phone wording (the sheet); `responsive` switches to the
 * long wording and taller rows at lg (/supporter).
 */
export function BaronCompare({ className, variant = 'responsive' }: { className?: string; variant?: 'short' | 'responsive' }) {
  const t = useT();
  const wide = variant === 'responsive';
  // {count}: the free daily positions (2026-12-30 audit: "Daily plan" hid the 20-a-day cap).
  const vars = { count: FREE_MAX_POSITIONS };
  const text = (long: MessageKey, short: MessageKey) =>
    !wide || long === short ? (
      t(short, vars)
    ) : (
      <>
        <span className="hidden lg:inline">{t(long, vars)}</span>
        <span className="lg:hidden">{t(short, vars)}</span>
      </>
    );
  const cell = clsx(CELL, wide && 'lg:h-10');
  return (
    <div className={clsx('overflow-hidden border-2 border-text-primary bg-surface shadow-card', className)}>
      <table className={clsx('w-full table-fixed border-collapse text-[13px] text-text-primary', wide && 'lg:text-sm')} data-testid="baron-compare">
        <colgroup>
          <col className={clsx('w-[84px]', wide && 'lg:w-[120px]')} />
          <col />
          <col className="w-[41%]" />
        </colgroup>
        <thead>
          <tr className="border-b-2 border-text-primary bg-surface-3">
            <th className={cell}>
              <span className="sr-only">{t('baron.compare.what')}</span>
            </th>
            <th className={clsx(cell, 'font-semibold')}>{t('baron.compare.free')}</th>
            <th className={clsx(cell, 'bg-gold-light/25 font-semibold')}>
              <span className="inline-flex items-center gap-1.5">
                <CoinIcon className="h-3.5 w-3.5" /> {t('baron.tag')}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.label} className="border-t border-text-primary/15 first:border-t-0">
              <th scope="row" className={clsx(cell, 'font-semibold')}>
                {text(r.label, r.labelShort ?? r.label)}
              </th>
              <td className={clsx(cell, 'overflow-hidden text-ellipsis')}>{text(r.free, r.freeShort)}</td>
              <td className={clsx(cell, 'overflow-hidden text-ellipsis bg-gold-light/25 font-bold')}>{text(r.baron, r.baronShort)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
