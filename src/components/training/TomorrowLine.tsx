import { useDueTomorrowCount } from '../../hooks/useDueTomorrowCount';
import { useDailyPlan } from '../../hooks/useDailyPlan';
import { useJourney } from '../../hooks/useJourney';
import { useLiveMultiplier } from '../gold/GoldMultiplierChip';
import { heldEstates } from '../../lib/rent';
import { ESTATE_NAME } from '../../lib/journey';
import { STREAK_BONUS_DAYS, streakBonus } from '../../lib/gold';
import { useT } from '../../i18n/useT';

/**
 * Why to come back tomorrow, as facts (2026-12-30 audit, row 3.5): the
 * positions due, what the estates pay on a day you train, and the streak
 * bonus tomorrow's session reaches. A fact with nothing to say is left out;
 * with none, the block is.
 */
export function TomorrowLine() {
  const t = useT();
  // What comes due tomorrow, plus what is due now and still waiting.
  const due = (useDueTomorrowCount().data ?? 0) + (useDailyPlan().dueCount ?? 0);
  const { data: journey } = useJourney();
  const live = useLiveMultiplier();
  const estates = journey ? heldEstates(journey) : [];
  const rent = journey?.rentPerDay ?? 0;
  const days = Math.min(live.streakDays, STREAK_BONUS_DAYS);
  const next = days < STREAK_BONUS_DAYS ? streakBonus(days + 1) : 0;

  const facts = [
    due > 0 ? { id: 'due', text: t('tomorrow.due', { count: due }) } : null,
    rent > 0 && estates.length > 0
      ? {
          id: 'rent',
          text:
            estates.length === 1
              ? t('tomorrow.rentOne', { estate: t.label('estate', estates[0].id, ESTATE_NAME[estates[0].id] ?? estates[0].id), count: rent })
              : t('tomorrow.rentMany', { count: rent }),
        }
      : null,
    next > 0 ? { id: 'streak', text: t('tomorrow.streak', { pct: `+${Math.round(next * 100)}%` }) } : null,
  ].filter((f): f is { id: string; text: string } => f != null);
  if (facts.length === 0) return null;

  return (
    <section className="flex flex-col gap-1 border-2 border-text-primary bg-surface px-3 py-2" data-testid="complete-tomorrow">
      <span className="label">{t('tomorrow.title')}</span>
      <ul className="flex flex-col gap-0.5 text-sm text-text-primary">
        {facts.map((f) => (
          <li key={f.id} data-testid={`complete-tomorrow-${f.id}`}>
            {f.text}
          </li>
        ))}
      </ul>
    </section>
  );
}
