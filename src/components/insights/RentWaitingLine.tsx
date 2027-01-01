import { useJourney } from '../../hooks/useJourney';
import { heldEstates, rentWaiting } from '../../lib/rent';
import { ESTATE_NAME } from '../../lib/journey';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';

/**
 * "Your Mill has 10 gold waiting" on the plan card (audit row 3.6): estate
 * rent pays on a day you train, and the card collects it itself once you
 * have (useRentClaim), so before the first position it says what's waiting.
 */
export function RentWaitingLine({ today, trainedToday }: { today: string; trainedToday: boolean }) {
  const t = useT();
  const { data: s } = useJourney();
  if (!s || trainedToday) return null;
  const { gold, collectedToday } = rentWaiting(s, today);
  if (gold <= 0 || collectedToday) return null;
  const estates = heldEstates(s);
  if (estates.length === 0) return null;
  const text =
    estates.length === 1
      ? t('plan.rent.one', { estate: t.label('estate', estates[0].id, ESTATE_NAME[estates[0].id] ?? estates[0].id), count: gold })
      : t('plan.rent.many', { count: gold });
  return (
    <p className="flex items-center gap-2 border-2 border-gold-dark bg-accent/10 px-3 py-2 text-sm font-semibold text-text-primary" data-testid="plan-rent">
      <CoinIcon className="h-4 w-4 shrink-0" />
      {text}
    </p>
  );
}
