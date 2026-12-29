import clsx from 'clsx';
import type { CheckoutPlan } from '../../lib/supporterPricing';
import { annualSavingPct, formatUsd } from '../../lib/regionalPricing';
import { LIFETIME_CAP, LIFETIME_PRICE_USD } from '../../lib/baronOffers';
import { useSupporterPricing } from '../../hooks/useSupporterPricing';
import { useBaronOffers } from '../../hooks/useBaronOffers';
import { useT } from '../../i18n/useT';

const OPTION =
  'relative flex flex-col items-start gap-0.5 border-2 px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60';

/**
 * Monthly or annual, side by side: monthly shows its price,
 * annual its monthly equivalent with "Billed annually" and the saving. Prices
 * are the visitor's band (useSupporterPricing, src/lib/regionalPricing.ts).
 * With `lifetime`, a full-width third option below: the one-time Lifetime
 * Baron with its live "N of 25 left" (useBaronOffers), disabled once sold out.
 */
export function SupporterPlanChoice({
  value,
  onChange,
  lifetime = false,
  className,
}: {
  value: CheckoutPlan;
  onChange: (plan: CheckoutPlan) => void;
  lifetime?: boolean;
  className?: string;
}) {
  const t = useT();
  const { pricing } = useSupporterPricing();
  const { lifetimeLeft } = useBaronOffers();
  const options: { plan: 'monthly' | 'annual'; price: string; billed: string; badge?: string }[] = [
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
  const soldOut = lifetimeLeft <= 0;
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
            className={clsx(OPTION, selected ? 'border-gold-dark bg-accent/15' : 'border-text-primary/30 hover:border-text-primary')}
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
      {lifetime && (
        <button
          type="button"
          role="radio"
          aria-checked={value === 'lifetime'}
          disabled={soldOut}
          onClick={() => onChange('lifetime')}
          data-testid="supporter-plan-lifetime"
          className={clsx(
            OPTION,
            'col-span-2',
            value === 'lifetime' ? 'border-gold-dark bg-accent/15' : 'border-text-primary/30 hover:border-text-primary',
          )}
        >
          <span className="label">{t('supporterPlan.lifetime')}</span>
          <span className="font-mono text-lg font-semibold text-text-primary">
            {t('supporterPlan.once', { amount: formatUsd(LIFETIME_PRICE_USD) })}
          </span>
          <span className="text-xs text-text-primary">{t('supporterPlan.lifetimeBody')}</span>
          <span
            className="absolute -top-2.5 right-2 border-2 border-text-primary bg-text-primary px-1.5 font-mono text-[10px] uppercase tracking-tight text-bg"
            data-testid="supporter-plan-lifetime-left"
          >
            {soldOut ? t('supporterPlan.soldOut') : t('supporterPlan.left', { left: String(lifetimeLeft), cap: String(LIFETIME_CAP) })}
          </span>
        </button>
      )}
    </div>
  );
}
