import { useCallback } from 'react';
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
          return ESTATE_NAME[p.id] ?? p.id;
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
          return next ? t('prize.gate', { name: JOURNEY_MAP_NAME[next.id] }) : t('prize.gateEnd');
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
