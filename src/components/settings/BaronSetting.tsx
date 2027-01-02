import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { KnightBust, useMyAvatarParts } from '../knight/KnightBust';
import { resolveAvatar } from '../../lib/avatar';
import { useMyLook } from '../../hooks/useMyLook';
import { useSupporter } from '../../hooks/useSupporter';
import { useSupporterCheckout } from '../../hooks/useSupporterCheckout';
import { CoinIcon } from '../icons/CoinIcon';
import { ChevronIcon } from '../icons/ChevronIcon';
import { useT } from '../../i18n/useT';

const SIGNED_OUT = resolveAvatar(null, 'player');

/** The player's own knight in the Baron's gold frame: what they look like as a Baron (or already do). */
function BaronBust({ className }: { className?: string }) {
  const parts = useMyAvatarParts() ?? SIGNED_OUT;
  const look = useMyLook();
  return <KnightBust parts={parts} loadout={look.data ?? []} baron className={clsx('shadow-card', className)} />;
}

/**
 * /profile#supporter, right after Look (audit 4.8, 2027-01-01). A free player
 * sees one row with their knight in the Baron's gold frame, leading to
 * /supporter (the plans and checkout). A Baron sees their status (renews /
 * ends / Lifetime / invite grant), their founder seat, and "Manage billing"
 * when there is a Stripe subscription to manage.
 */
export function BaronSetting() {
  const t = useT();
  const { status, isSupporter, isPending } = useSupporter();
  const { manage, pending, error } = useSupporterCheckout();
  if (isPending) return null;

  const frame = 'border-[3px] border-gold-dark bg-gold-light/15 shadow-card';

  if (!isSupporter) {
    // One row below Look (audit 4.8: the full card filled a phone's first
    // screen of settings). The plans and checkout live on /supporter.
    return (
      <section id="supporter" className="scroll-mt-20" data-testid="supporter-setting" data-settings-section>
        <Link to="/supporter" className={clsx('flex items-center gap-3 px-3 py-2.5 text-text-primary hover:bg-gold-light/25', frame)} data-testid="profile-baron-row">
          <BaronBust className="h-10 w-10" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{status?.early ? t('profile.baron.rowAgain') : t('profile.baron.row')}</span>
            <span className="block truncate text-sm">{t('profile.baron.rowSub')}</span>
          </span>
          <ChevronIcon className="h-4 w-4 shrink-0" />
        </Link>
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
