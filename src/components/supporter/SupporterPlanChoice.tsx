import clsx from 'clsx';
import type { SupporterPlan } from '../../lib/supporterPricing';
import { annualSavingPct, formatUsd } from '../../lib/regionalPricing';
import { useSupporterPricing } from '../../hooks/useSupporterPricing';
import { useT } from '../../i18n/useT';

/**
 * Monthly or annual, side by side: monthly shows its price,
 * annual its monthly equivalent with "Billed annually" and the saving. Prices
 * are the visitor's band (useSupporterPricing, src/lib/regionalPricing.ts).
 */
export function SupporterPlanChoice({
  value,
  onChange,
  className,
}: {
  value: SupporterPlan;
  onChange: (plan: SupporterPlan) => void;
  className?: string;
}) {
  const t = useT();
  const { pricing } = useSupporterPricing();
  const options: { plan: SupporterPlan; price: string; billed: string; badge?: string }[] = [
    {
      plan: 'monthly',
      price: t('supporterPlan.perMonth', { amount: formatUsd(pricing.monthly.perMonth) }),
      billed: t('supporterPlan.billedMonthly'),
    },
    {
      plan: 'annual',
      price: t('supporterPlan.perMonth', { amount: formatUsd(pricing.annual.perMonth) }),
      billed: t('supporterPlan.billedAnnually', { amount: formatUsd(pricing.annual.perYear) }),
      badge: t('supporterPlan.save', { pct: String(annualSavingPct(pricing)) }),
    },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t('supporterPlan.label')}
      className={clsx('grid grid-cols-2 gap-2', className)}
      data-testid="supporter-plan-choice"
    >
      {options.map((o) => {
        const selected = value === o.plan;
        return (
          <button
            key={o.plan}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.plan)}
            data-testid={`supporter-plan-${o.plan}`}
            className={clsx(
              'relative flex flex-col items-start gap-0.5 border-2 px-3 py-2.5 text-left transition-colors',
              selected ? 'border-gold-dark bg-accent/15' : 'border-text-primary/30 hover:border-text-primary',
            )}
          >
            <span className="label">{o.plan === 'annual' ? t('supporterPlan.annual') : t('supporterPlan.monthly')}</span>
            <span className="font-mono text-lg font-semibold text-text-primary">{o.price}</span>
            <span className="text-xs text-text-primary">{o.billed}</span>
            {o.badge && (
              <span className="absolute -top-2.5 right-2 border-2 border-gold-dark bg-gold-dark px-1.5 font-mono text-[10px] uppercase tracking-tight text-bg">
                {o.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
