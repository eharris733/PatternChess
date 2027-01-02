import { useJourney } from '../../hooks/useJourney';
import { heldEstates, rentWaiting } from '../../lib/rent';
import { ESTATE_NAME } from '../../lib/journey';
import { useT } from '../../i18n/useT';

/**
 * "Your Mill has 10 gold waiting" (audit row 3.6; the dashboard's rent
 * notice since 2027-01-01): estate rent pays on a day you train, and the plan
 * card collects it itself once you have (useRentClaim), so before the first
 * position it says what's waiting. Null when nothing waits.
 */
export function useRentWaitingText(today: string, trainedToday: boolean): string | null {
  const t = useT();
  const { data: s } = useJourney();
  if (!s || trainedToday) return null;
  const { gold, collectedToday } = rentWaiting(s, today);
  if (gold <= 0 || collectedToday) return null;
  const estates = heldEstates(s);
  if (estates.length === 0) return null;
  return estates.length === 1
    ? t('plan.rent.one', { estate: t.label('estate', estates[0].id, ESTATE_NAME[estates[0].id] ?? estates[0].id), count: gold })
    : t('plan.rent.many', { count: gold });
}
