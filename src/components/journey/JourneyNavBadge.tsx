import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useJourney } from '../../hooks/useJourney';
import { useNewArmoryItems } from '../../hooks/useNewArmoryItems';
import { useT } from '../../i18n/useT';
import { rentWaiting } from '../../lib/rent';
import { detectTimezone, localDate } from '../../services/streakService';
import { CoinIcon } from '../icons/CoinIcon';

/**
 * What waits on the journey, on its sidebar entry (walkthrough P7 + P8):
 * a coin with the amount when estate rent is waiting, else a dot while new
 * gear sits unworn and unseen in the armory. Signed-in players only (the
 * sidebar renders it only then), so a guest never reads the journey.
 */
export function useJourneyWaiting(): { rent: number; newGear: number } {
  const { profile } = useAuth();
  const { data: s } = useJourney();
  const { newIds } = useNewArmoryItems();
  if (!s) return { rent: 0, newGear: 0 };
  const today = localDate(profile?.timezone ?? detectTimezone());
  const { gold, collectedToday } = rentWaiting(s, today);
  return { rent: collectedToday ? 0 : gold, newGear: newIds.length };
}

export function JourneyNavBadge({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const { rent, newGear } = useJourneyWaiting();
  if (rent > 0) {
    return (
      <span
        data-testid="nav-journey-rent"
        title={t('nav.journey.rent', { count: rent })}
        aria-label={t('nav.journey.rent', { count: rent })}
        className={clsx(
          'inline-flex items-center gap-0.5 border-2 border-text-primary bg-gold-light font-mono font-bold leading-none tabular-nums text-text-primary',
          collapsed ? 'absolute -right-3 -top-2.5 h-4 px-0.5 text-[10px]' : 'h-5 px-1 text-[11px]',
        )}
      >
        <CoinIcon className={collapsed ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
        {rent}
      </span>
    );
  }
  if (newGear > 0) {
    return (
      <span
        data-testid="nav-journey-new"
        title={t('nav.journey.newGear')}
        aria-label={t('nav.journey.newGear')}
        className={clsx('block h-2.5 w-2.5 border-2 border-text-primary bg-gold-light', collapsed && 'absolute -right-1.5 -top-1')}
      />
    );
  }
  return null;
}
