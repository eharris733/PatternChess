import type { ReactNode } from 'react';
import clsx from 'clsx';
import type { CheckoutPlan } from '../../lib/supporterPricing';
import { formatUsd } from '../../lib/regionalPricing';
import { LIFETIME_CAP, LIFETIME_PRICE_USD } from '../../lib/baronOffers';
import { useSupporterPricing } from '../../hooks/useSupporterPricing';
import { useBaronOffers } from '../../hooks/useBaronOffers';
import { useT } from '../../i18n/useT';

/**
 * Monthly, Annual and Lifetime as three tiles in a row: each tile's label,
 * its price and one line under it (monthly: "Cancel any time"; annual its
 * yearly bill; Lifetime the live "N of 25 left" from useBaronOffers, and
 * disabled once sold out). Prices are the visitor's band
 * (useSupporterPricing, src/lib/regionalPricing.ts); Lifetime is the same
 * everywhere. `short` is the phone/sheet wording; `responsive` switches to
 * the long wording at lg.
 */
export function SupporterPlanChoice({
  value,
  onChange,
  className,
  variant = 'responsive',
}: {
  value: CheckoutPlan;
  onChange: (plan: CheckoutPlan) => void;
  className?: string;
  variant?: 'short' | 'responsive';
}) {
  const t = useT();
  const { pricing } = useSupporterPricing();
  const { lifetimeLeft } = useBaronOffers();
  const wide = variant === 'responsive';
  const soldOut = lifetimeLeft <= 0;
  const both = (long: ReactNode, short: ReactNode) =>
    wide && long !== short ? (
      <>
        <span className="hidden lg:inline">{long}</span>
        <span className="lg:hidden">{short}</span>
      </>
    ) : (
      short
    );
  const counts = { left: String(lifetimeLeft), cap: String(LIFETIME_CAP) };
  // Until one sells, "25 of 25 left" reads as "nobody bought": say the cap instead (2026-12-30 audit).
  const left = soldOut
    ? t('supporterPlan.soldOut')
    : lifetimeLeft >= LIFETIME_CAP
      ? t('supporterPlan.limited', counts)
      : both(t('supporterPlan.left', counts), t('supporterPlan.leftShort', counts));
  const tiles: { plan: CheckoutPlan; label: string; price: string; unit: string; sub: ReactNode; disabled?: boolean }[] = [
    {
      plan: 'monthly',
      label: t('supporterPlan.monthly'),
      price: t('supporterPlan.price', { amount: formatUsd(pricing.monthly.perMonth) }),
      unit: t('supporterPlan.unitMonth'),
      sub: both(t('supporterPlan.cancelShort'), t('supporterPlan.aMonth')),
    },
    {
      plan: 'annual',
      label: t('supporterPlan.annual'),
      price: t('supporterPlan.price', { amount: formatUsd(pricing.annual.perMonth) }),
      unit: t('supporterPlan.unitMonth'),
      sub: both(
        t('supporterPlan.billedYear', { amount: formatUsd(pricing.annual.perYear) }),
        t('supporterPlan.aYear', { amount: formatUsd(pricing.annual.perYear) }),
      ),
    },
    {
      plan: 'lifetime',
      label: t('supporterPlan.lifetime'),
      price: t('supporterPlan.price', { amount: formatUsd(LIFETIME_PRICE_USD) }),
      unit: t('supporterPlan.unitOnce'),
      sub: <span data-testid="supporter-plan-lifetime-left">{left}</span>,
      disabled: soldOut,
    },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t('supporterPlan.label')}
      className={clsx('grid grid-cols-3 gap-2', wide && 'lg:gap-3', className)}
      data-testid="supporter-plan-choice"
    >
      {tiles.map((o) => {
        const selected = value === o.plan;
        return (
          <button
            key={o.plan}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={o.disabled}
            onClick={() => onChange(o.plan)}
            data-testid={`supporter-plan-${o.plan}`}
            className={clsx(
              'flex h-20 min-w-0 flex-col items-start justify-between overflow-hidden px-2.5 py-2 text-left text-text-primary shadow-[2px_2px_0_rgb(var(--text-primary))] transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              wide && 'lg:h-[88px] lg:px-3.5 lg:py-2.5',
              selected ? 'border-[3px] border-gold-dark bg-gold-light/25' : 'border-2 border-text-primary bg-surface hover:bg-surface-3',
            )}
          >
            <span className="whitespace-nowrap font-mono text-[11px] font-bold uppercase text-gold-dark">{o.label}</span>
            <span className="whitespace-nowrap">
              <span className={clsx('text-[22px] font-bold leading-none', wide && 'lg:text-[26px]')}>{o.price}</span>
              {/* The unit ("/month", "once") only fits the wide tiles. */}
              {o.unit && wide && <span className="hidden text-sm lg:inline"> {o.unit}</span>}
            </span>
            <span className={clsx('max-w-full truncate text-xs', wide && 'lg:text-[13px]')}>{o.sub}</span>
          </button>
        );
      })}
    </div>
  );
}
