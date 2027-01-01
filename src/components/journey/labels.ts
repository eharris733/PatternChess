import { useCallback, useMemo } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useJourney } from '../../hooks/useJourney';
import { openingsPerDay, playoutsPerDay } from '../../lib/dailyGoal';
import { perkGoldPerDay, type TypicalDay } from '../../lib/gold';
import { useT } from '../../i18n/useT';
import { ESTATES } from '../../lib/armoryArt';
import { itemById, perkValue, type Item, type PerkKind } from '../../lib/equipment';
import { ESTATE_NAME, JOURNEY_MAPS, JOURNEY_MAP_NAME, type Prize } from '../../lib/journey';
import type { MessageKey } from '../../i18n/i18n';

const ESTATE_RENT = Object.fromEntries(ESTATES.map((e) => [e.id, e.rent]));

/**
 * Words for the journey: prizes, perks, rarities, slots. Item, map and estate
 * names are proper names from the data (src/lib/equipment.ts, journey.ts) and
 * stay in English, like opening names; the rest is translated.
 */
export function useJourneyWords() {
  const t = useT();
  const perk = useCallback((kind: PerkKind, value: number) => t(`perk.${kind}` as MessageKey, { value }), [t]);
  const itemPerk = useCallback((it: Item, level = 1) => perk(it.perk, perkValue(it.perk, it.rarity, level)), [perk]);
  const prizeLabel = useCallback(
    (p: Prize | null, mapId: string): string => {
      if (!p) return '';
      switch (p.type) {
        case 'item':
          return itemById(p.id)?.name ?? p.id;
        case 'estate':
          return t.label('estate', p.id, ESTATE_NAME[p.id] ?? p.id);
        case 'gold':
          return t('prize.gold', { amount: p.amount });
        case 'freeze':
          return t('prize.freeze');
        case 'hammer':
          return t('prize.hammer');
        case 'book':
          return t('prize.book');
        case 'gate': {
          const i = JOURNEY_MAPS.findIndex((m) => m.id === mapId);
          const next = JOURNEY_MAPS[i + 1];
          return next ? t('prize.gate', { name: t.label('journeyMap', next.id, JOURNEY_MAP_NAME[next.id] ?? next.id) }) : t('prize.gateEnd');
        }
      }
    },
    [t],
  );
  const prizeSub = useCallback(
    (p: Prize | null): string => {
      if (!p) return '';
      switch (p.type) {
        case 'item': {
          const it = itemById(p.id);
          return it ? itemPerk(it) : '';
        }
        case 'estate':
          return t('prize.estateSub', { amount: ESTATE_RENT[p.id] ?? 0 });
        case 'gold':
          return t('prize.goldSub');
        case 'freeze':
          return t('prize.freezeSub');
        case 'hammer':
          return t('prize.hammerSub');
        case 'book':
          return t('prize.bookSub');
        case 'gate':
          return t('prize.gateSub');
      }
    },
    [t, itemPerk],
  );
  return { t, perk, itemPerk, prizeLabel, prizeSub };
}

/**
 * The journey screens' words, with gear priced in gold a day for this
 * player's usual day (their plan's counts and their rent; audit 4.2), so a
 * Cudgel compares with a Mill. Only the journey screens use it: it reads the
 * journey state.
 */
export function usePricedJourneyWords() {
  const words = useJourneyWords();
  const { t, itemPerk, prizeSub: plainSub } = words;
  const { profile } = useAuth();
  const rent = useJourney().data?.rentPerDay ?? 0;
  const goals = profile?.dailyGoals;
  const day = useMemo<TypicalDay>(
    () => ({ positions: goals?.positionsPerDay ?? 10, openings: openingsPerDay(goals ?? null), endgames: playoutsPerDay(goals ?? null), rent }),
    [goals, rent],
  );
  const prizeSub = useCallback(
    (p: Prize | null): string => {
      const it = p?.type === 'item' ? itemById(p.id) : undefined;
      if (!it) return plainSub(p);
      const daily = perkGoldPerDay(it.perk, perkValue(it.perk, it.rarity, 1), day);
      return daily != null ? `${itemPerk(it)} · ${t('prize.perDay', { amount: daily })}` : itemPerk(it);
    },
    [plainSub, itemPerk, t, day],
  );
  return { ...words, prizeSub };
}
