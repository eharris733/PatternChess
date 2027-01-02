/**
 * The knight's journey for the iOS app: the web's own rules and pixel art
 * (src/lib), bundled to one script the app runs in JavaScriptCore
 * (Core/Journey/JourneyEngine.swift). Every function returns a JSON string.
 * Rebuild with `ios/scripts/build-journey.sh` after any change to those files.
 */
import { JOURNEY_MAPS, MAP_LOOK, ESTATE_NAME, RENT_HOLD_DAYS, cheapestJump, jumpOptions, mapById, rentDays } from '../../src/lib/journey';
import { ITEMS, MAX_LEVEL, SLOT_ART, itemById, loadoutFor, nextLookLevel, perkValue, shownItemIds, upgradeCost, upgradedArt, type Item, type Slot } from '../../src/lib/equipment';
import { ESTATES, KNIGHT_GRID, PRIZE_ICONS, RARITY_COLOR, itemIconPixels, rankBadgePixels, spritePixels } from '../../src/lib/armoryArt';
import { bustWithFace, knightWithFace } from '../../src/lib/knightFace';
import { DUEL_ASSIST_PRICES, GOLD_RATES, formatMultiplier, perkGoldPerDay, rankPurse, shortGold } from '../../src/lib/gold';
import { RANKS, RENOWN_PURSE, rankFor } from '../../src/lib/ranks';
import { AVATAR_OPTIONS, type AvatarParts } from '../../src/lib/avatar';
import { shopItems } from '../../src/lib/cosmeticShop';

const json = (v: unknown) => JSON.stringify(v);
const loadout = (ids: string[], levels?: Record<string, number>) => loadoutFor(ids.map((id) => itemById(id)).filter((i): i is Item => !!i), [], levels);
const LEVELS = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1);

export const data = () =>
  json({
    maps: JOURNEY_MAPS.map((m) => ({ ...m, look: MAP_LOOK[m.id] })),
    items: ITEMS.map((i) => ({
      id: i.id,
      name: i.name,
      slot: i.slot,
      rarity: i.rarity,
      color: RARITY_COLOR[i.rarity],
      perk: i.perk,
      perkValues: LEVELS.map((l) => perkValue(i.perk, i.rarity, l)),
      upgradeCosts: LEVELS.map((l) => upgradeCost(i.rarity, l)),
      nextLooks: LEVELS.map((l) => nextLookLevel(i, l)),
    })),
    estates: ESTATES.map((e) => ({ id: e.id, name: ESTATE_NAME[e.id] ?? e.name, rent: e.rent })),
    ranks: RANKS,
    renownPurse: RENOWN_PURSE,
    rankPurses: RANKS.map((r) => rankPurse(r.n)),
    rentHoldDays: RENT_HOLD_DAYS,
    positionGold: GOLD_RATES.position,
    shop: shopItems().filter((i) => i.kind !== 'flair'),
    faces: AVATAR_OPTIONS,
    assistPrices: DUEL_ASSIST_PRICES,
  });

/** `view` = { at, claimed, open }, `ctx` = { gold, baron, discountPct, firstJump }. */
export function options(mapId: string, view: string, ctx: string) {
  const list = jumpOptions(mapById(mapId)!, JSON.parse(view), JSON.parse(ctx));
  return json({ options: list, cheapest: cheapestJump(list) });
}
export const rank = (positions: number, activeDays: number) => json(rankFor({ positions, activeDays }));
export const shown = (items: string, hidden: string) => json(shownItemIds(JSON.parse(items), JSON.parse(hidden) as Slot[]));
export const days = (last: string | null, today: string) => json(rentDays(last, today));
/** A gear perk in gold a day (`day` = { positions, openings, endgames, rent }), or null. */
export const perDay = (kind: string, pct: number, day: string) => json(perkGoldPerDay(kind as Parameters<typeof perkGoldPerDay>[0], pct, JSON.parse(day)));
export const multiplier = (m: number) => json(formatMultiplier(m));
export const short = (n: number) => json(shortGold(n));

export function item(id: string, level = 1) {
  const it = itemById(id);
  return json(it ? itemIconPixels(upgradedArt(it, level), SLOT_ART[it.slot]) : null);
}
export function prize(type: string, id: string) {
  const s = type === 'estate' ? ESTATES.find((e) => e.id === id) : (PRIZE_ICONS as Record<string, { sprite: never; palette: never }>)[type];
  return json(s ? spritePixels(s.sprite, s.palette) : null);
}
export const badge = (n: number) => json(rankBadgePixels(n));
export const bust = (ids: string, parts: string, baron: boolean) => json(bustWithFace(loadout(JSON.parse(ids)), JSON.parse(parts) as AvatarParts, baron));
/** `levels`: the player's own items' levels, so upgrades show. */
export function knight(ids: string, parts: string, banner: boolean, levels: string) {
  const l = loadout(JSON.parse(ids), JSON.parse(levels));
  return json({ runs: knightWithFace(banner ? l : { ...l, banner: null }, JSON.parse(parts) as AvatarParts), size: KNIGHT_GRID });
}
