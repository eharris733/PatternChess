import { useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { KnightBust, useMyAvatarParts } from '../knight/KnightBust';
import { resolveAvatar } from '../../lib/avatar';
import { useMyLook } from '../../hooks/useMyLook';
import { useSupporter } from '../../hooks/useSupporter';
import { useSupporterCheckout } from '../../hooks/useSupporterCheckout';
import { DEFAULT_SUPPORTER_PLAN, type CheckoutPlan } from '../../lib/supporterPricing';
import { SupporterPlanChoice } from '../supporter/SupporterPlanChoice';
import { CoinIcon } from '../icons/CoinIcon';
import { CheckIcon } from '../icons/CheckIcon';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

const SIGNED_OUT = resolveAvatar(null, 'player');

/** The three things a Baron gets, one short line each (the full table is /supporter's BaronCompare). */
const PERKS: readonly MessageKey[] = ['profile.baron.perk.unlimited', 'profile.baron.perk.gold', 'profile.baron.perk.crown'];

function PerkList({ className }: { className?: string }) {
  const t = useT();
  return (
    <ul className={clsx('flex flex-col gap-0.5', className)} data-testid="baron-perks">
      {PERKS.map((k) => (
        <li key={k} className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
          <CheckIcon className="h-4 w-4 shrink-0 text-gold-dark" />
          <span className="truncate">{t(k)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The player's own knight in the Baron's gold frame: what they look like as a Baron (or already do). */
function BaronBust({ className }: { className?: string }) {
  const parts = useMyAvatarParts() ?? SIGNED_OUT;
  const look = useMyLook();
  return <KnightBust parts={parts} loadout={look.data ?? []} baron className={clsx('shadow-card', className)} />;
}

/**
 * /profile#supporter (2026-12-30): the first section. A free player sees a
 * gold-framed card with their own knight as a Baron, three perks, the plans
 * (SupporterPlanChoice, the visitor's price band) and "Become a Baron"
 * (useSupporterCheckout). A Baron sees their status (renews / ends /
 * Lifetime / invite grant), their founder seat, and "Manage billing" when
 * there is a Stripe subscription to manage.
 */
export function BaronSetting() {
  const t = useT();
  const { status, isSupporter, isPending } = useSupporter();
  const { checkout, manage, pending, error } = useSupporterCheckout();
  const [plan, setPlan] = useState<CheckoutPlan>(DEFAULT_SUPPORTER_PLAN);
  if (isPending) return null;

  const frame = 'border-[3px] border-gold-dark bg-gold-light/15 shadow-card';

  if (!isSupporter) {
    return (
      <section id="supporter" className={clsx('flex scroll-mt-20 flex-col gap-4 p-4 sm:p-5', frame)} data-testid="supporter-setting" data-settings-section>
        <div className="flex items-center gap-4">
          <BaronBust className="h-20 w-20 sm:h-24 sm:w-24" />
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-gold-dark">
              <CoinIcon className="h-3.5 w-3.5" />
              {t('baron.tag')}
            </span>
            <h2 className="heading-md truncate">{status?.early ? t('profile.baron.titleAgain') : t('profile.baron.title')}</h2>
            <PerkList className="hidden sm:flex" />
          </div>
        </div>
        <PerkList className="sm:hidden" />
        <SupporterPlanChoice value={plan} onChange={setPlan} variant="short" />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="button"
            className="btn-primary"
            disabled={pending != null}
            onClick={() => checkout(plan, 'profile')}
            data-testid="profile-baron-cta"
          >
            {pending === 'checkout' ? t('supporter.opening') : t('supporter.become')}
          </button>
          <Link to="/supporter" className="text-sm font-semibold text-text-primary underline underline-offset-2 hover:text-gold-dark">
            {t('profile.baron.compare')}
          </Link>
        </div>
        {error && <p className="text-sm text-incorrect">{error}</p>}
      </section>
    );
  }

  const end = status?.currentPeriodEnd?.toLocaleDateString() ?? null;
  const grantEnd = status?.grantEndsAt?.toLocaleDateString() ?? null;
  const subscribed = !!status?.subscribed;
  const statusLine = status?.lifetime
    ? t('profile.baron.lifetime')
    : subscribed
      ? status?.status === 'past_due'
        ? t('profile.baron.pastDue')
        : status?.cancelAtPeriodEnd && end
          ? t('profile.baron.ends', { date: end })
          : end
            ? t('profile.baron.renews', { date: end })
            : t('profile.baron.active')
      : grantEnd
        ? t('profile.baron.grant', { date: grantEnd })
        : t('profile.baron.active');
  const seat = status?.founderSeat ?? null;

  return (
    <section id="supporter" className={clsx('flex scroll-mt-20 flex-col gap-3 p-4 sm:p-5', frame)} data-testid="supporter-setting" data-settings-section>
      <div className="flex items-center gap-4">
        <BaronBust className="h-16 w-16 sm:h-20 sm:w-20" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-gold-dark">
            <CoinIcon className="h-3.5 w-3.5" />
            {t('baron.tag')}
          </span>
          <h2 className="heading-md truncate">{t('profile.baron.youAre')}</h2>
          <p
            className="truncate text-sm font-semibold text-text-primary"
            data-testid={status?.lifetime ? 'supporter-lifetime' : subscribed ? 'supporter-status' : 'supporter-grant'}
          >
            {statusLine}
          </p>
        </div>
      </div>
      {(seat || (subscribed && grantEnd)) && (
        <dl className="flex flex-col border-t-2 border-gold-dark/30 pt-2 text-sm text-text-primary">
          {seat && (
            <div className="flex items-center justify-between gap-3 py-1" data-testid="supporter-founder-seat">
              <dt className="truncate font-semibold">{t('profile.baron.seat', { seat: String(seat.seat) })}</dt>
              <dd className="shrink-0 font-mono text-xs uppercase">
                {seat.callDone && seat.diagnosisSent ? t('profile.baron.seatDone') : t('profile.baron.seatBooking')}
              </dd>
            </div>
          )}
          {subscribed && grantEnd && (
            <div className="flex items-center justify-between gap-3 py-1" data-testid="supporter-grant">
              <dt className="truncate font-semibold">{t('profile.baron.inviteRewards')}</dt>
              <dd className="shrink-0 font-mono text-xs">{t('profile.baron.until', { date: grantEnd })}</dd>
            </div>
          )}
        </dl>
      )}
      {subscribed && !status?.lifetime && (
        <div>
          <button type="button" className="btn-outline bg-surface" disabled={pending != null} onClick={manage}>
            {pending === 'portal' ? t('supporter.opening') : t('profile.baron.manage')}
          </button>
        </div>
      )}
      {error && <p className="text-sm text-incorrect">{error}</p>}
    </section>
  );
}
