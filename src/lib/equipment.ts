/**
 * The armory: every piece of equipment a knight can wear, and its perk.
 * Pure data, shared by the client and the server (which reads equipped
 * perks when it pays gold), like src/lib/gold.ts.
 *
 * Rules:
 * - Items are interchangeable: any item fits its slot, whatever your rank.
 *   Ranks unlock only their title, badge and gold purse (src/lib/ranks.ts).
 * - Every item has a perk, and its size comes only from the item's rarity
 *   (PERK_SCALE), so a rarer item is always the better one.
 * - `baron` items come only from crown squares, which open for Barons.
 * - Items come from map squares (src/lib/journey.ts), the blacksmith and
 *   achievements.
 */
import { RARITIES, type Loadout, type Material, type Rarity, type Trim } from './armoryArt';
import type { GoldReason } from './gold';

export type Slot = 'helm' | 'armour' | 'weapon' | 'shield' | 'cloak' | 'boots' | 'aura' | 'banner';
export const SLOTS: readonly Slot[] = ['helm', 'armour', 'weapon', 'shield', 'cloak', 'boots', 'aura', 'banner'];
export const SLOT_LABEL: Record<Slot, string> = {
  helm: 'Helm',
  armour: 'Armour',
  weapon: 'Weapon',
  shield: 'Shield',
  cloak: 'Cloak',
  boots: 'Boots',
  aura: 'Aura',
  banner: 'Banner',
};
/** The Loadout key each slot draws into (src/lib/armoryArt.ts). */
export const SLOT_ART: Record<Slot, keyof Loadout> = {
  helm: 'helm',
  armour: 'torso',
  weapon: 'weapon',
  shield: 'shield',
  cloak: 'cloak',
  boots: 'legs',
  aura: 'aura',
  banner: 'banner',
};

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

/**
 * What a perk boosts. The gold kinds are percentages on that kind of payout
 * (src/lib/gold.ts reasons); `rent` is a percentage on estate rent; `jumps`
 * takes a percentage off every map jump.
 */
export type PerkKind = 'positions' | 'endgames' | 'openings' | 'mastery' | 'all' | 'rent' | 'jumps';

/** Perk size by rarity, common → legendary. Strictly increasing, always. */
export const PERK_SCALE: Record<PerkKind, readonly [number, number, number, number, number]> = {
  positions: [3, 5, 8, 12, 18],
  endgames: [3, 5, 8, 12, 18],
  openings: [3, 5, 8, 12, 18],
  mastery: [3, 5, 8, 12, 18],
  all: [2, 3, 5, 7, 10],
  rent: [5, 10, 15, 25, 40],
  jumps: [3, 5, 8, 12, 18],
};

/**
 * Blacksmith levels: I (as found) to V. Each level adds a fifth of the item's
 * base perk, and at least 1, so no upgrade is "+4% → +4%" (2026-12-30 audit:
 * a common +3% perk rounded to the same value at II and III).
 */
export const MAX_LEVEL = 5;

export function perkValue(kind: PerkKind, rarity: Rarity, level = 1): number {
  const base = PERK_SCALE[kind][RARITIES.indexOf(rarity)];
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
  return base + Math.max(lv - 1, Math.round(base * 0.2 * (lv - 1)));
}

/** Gold to raise an item from `level` to `level + 1` (a hammer pays one instead). Doubles each level. */
// Retuned ×1.35 on 2026-12-29 with the streak and combo multipliers (journey.test.ts pacing).
export const UPGRADE_BASE: Record<Rarity, number> = { common: 80, uncommon: 135, rare: 215, epic: 350, legendary: 540 } as Record<Rarity, number>;
export function upgradeCost(rarity: Rarity, level: number): number | null {
  if (level >= MAX_LEVEL) return null;
  return UPGRADE_BASE[rarity] * 2 ** (Math.max(1, level) - 1);
}

export const LEVEL_NUMERAL = ['', 'I', 'II', 'III', 'IV', 'V'] as const;

export function perkLabel(kind: PerkKind, rarity: Rarity, level = 1): string {
  const v = perkValue(kind, rarity, level);
  switch (kind) {
    case 'positions':
      return `+${v}% gold from positions`;
    case 'endgames':
      return `+${v}% gold from endgames`;
    case 'openings':
      return `+${v}% gold from openings`;
    case 'mastery':
      return `+${v}% gold from mastered positions`;
    case 'all':
      return `+${v}% gold from everything`;
    case 'rent':
      return `+${v}% estate rent`;
    case 'jumps':
      return `Jumps cost ${v}% less`;
  }
}

export interface Item {
  id: string;
  name: string;
  slot: Slot;
  rarity: Rarity;
  perk: PerkKind;
  /** Only on crown squares, which open for Barons. */
  baron?: boolean;
  /**
   * Gear never found on the map: earned elsewhere and granted by the server
   * (functions/_shared/earnedGear.ts). `story` = beat this challenger in The
   * Lord of the Board; `rung` = this many lifetime positions trained;
   * `starter` = every knight has it from the start, worn when the slot is
   * empty (walkthrough P5: an empty armory made the idea fall flat).
   */
  earned?: { story: string } | { rung: number } | { starter: true };
  /** The art: this slot's entry of a Loadout. */
  art: Partial<Loadout>;
}

const h = (id: string, name: string, rarity: Rarity, perk: PerkKind, art: Loadout['helm'], baron = false): Item => ({ id, name, slot: 'helm', rarity, perk, baron, art: { helm: art } });
const a = (id: string, name: string, rarity: Rarity, perk: PerkKind, art: Loadout['torso'], baron = false): Item => ({ id, name, slot: 'armour', rarity, perk, baron, art: { torso: art } });
const w = (id: string, name: string, rarity: Rarity, perk: PerkKind, art: Loadout['weapon'], baron = false): Item => ({ id, name, slot: 'weapon', rarity, perk, baron, art: { weapon: art } });
const s = (id: string, name: string, rarity: Rarity, perk: PerkKind, art: Loadout['shield'], baron = false): Item => ({ id, name, slot: 'shield', rarity, perk, baron, art: { shield: art } });
const c = (id: string, name: string, rarity: Rarity, art: Loadout['cloak'], baron = false): Item => ({ id, name, slot: 'cloak', rarity, perk: 'rent', baron, art: { cloak: art } });
const b = (id: string, name: string, rarity: Rarity, art: Loadout['legs'], baron = false): Item => ({ id, name, slot: 'boots', rarity, perk: 'jumps', baron, art: { legs: art } });
const au = (id: string, name: string, rarity: Rarity, art: Loadout['aura'], baron = false): Item => ({ id, name, slot: 'aura', rarity, perk: 'mastery', baron, art: { aura: art } });
const bn = (id: string, name: string, rarity: Rarity, art: Loadout['banner'], baron = false): Item => ({ id, name, slot: 'banner', rarity, perk: 'openings', baron, art: { banner: art } });

const RED = '#B0302A';
const GOLD = '#E4B842';
const DARK = '#2B2F36';

/** The starter gear every knight owns (walkthrough P5). */
export const STARTER_ITEM_ID = 'wooden-sword';

export const ITEMS: readonly Item[] = [
  // Helms
  h('straw-hood', 'Straw Hood', 'common', 'openings', { shape: 'hood', material: 'rags' }),
  h('scholars-hood', "Scholar's Hood", 'uncommon', 'openings', { shape: 'hood', material: 'scholar' }),
  h('kettle-hat', 'Kettle Hat', 'uncommon', 'positions', { shape: 'kettle', material: 'iron', trim: 'leather' }),
  h('mail-coif', 'Mail Coif', 'rare', 'endgames', { shape: 'coif', material: 'iron' }),
  h('great-helm', 'Great Helm', 'rare', 'mastery', { shape: 'greathelm', material: 'steel' }),
  h('plumed-helm', 'Plumed Helm', 'epic', 'all', { shape: 'plumed', material: 'steel', trim: 'gold', cloth: 'royal' }),
  h('horned-helm', 'Horned Helm', 'epic', 'mastery', { shape: 'horned', material: 'obsidian', trim: 'crimson' }),
  h('champions-helm', "Champion's Helm", 'legendary', 'mastery', { shape: 'greathelm', material: 'gilded', trim: 'gold' }),
  h('crown-helm', 'Crown Helm', 'legendary', 'all', { shape: 'crowned', material: 'gilded', trim: 'gold' }, true),
  // Armour
  a('patched-tunic', 'Patched Tunic', 'common', 'positions', { shape: 'tunic', material: 'rags', trim: 'rope' }),
  a('leather-jerkin', 'Leather Jerkin', 'uncommon', 'openings', { shape: 'tunic', material: 'leather', trim: 'leather' }),
  a('gambeson', 'Gambeson', 'uncommon', 'endgames', { shape: 'gambeson', material: 'padded', trim: 'leather' }),
  a('hauberk', 'Hauberk', 'rare', 'positions', { shape: 'hauberk', material: 'iron', trim: 'leather' }),
  a('cuirass', 'Steel Cuirass', 'rare', 'endgames', { shape: 'cuirass', material: 'steel', trim: 'iron' }),
  a('order-tabard', 'Order Tabard', 'epic', 'mastery', { shape: 'tabard', material: 'steel', trim: 'gold', cloth: 'royal', emblem: GOLD }),
  a('juggernaut-plate', 'Juggernaut Plate', 'epic', 'endgames', { shape: 'juggernaut', material: 'obsidian', trim: 'crimson' }),
  a('kingsguard-plate', 'Kingsguard Plate', 'legendary', 'positions', { shape: 'cuirass', material: 'gilded', trim: 'gold' }),
  a('radiant-plate', 'Radiant Plate', 'legendary', 'all', { shape: 'radiant', material: 'gilded', trim: 'gold' }, true),
  // Weapons
  { ...w('wooden-sword', 'Wooden Sword', 'common', 'endgames', { shape: 'shortsword', material: 'wood', trim: 'leather' }), earned: { starter: true } },
  w('cudgel', 'Cudgel', 'common', 'positions', { shape: 'club', material: 'wood' }),
  w('iron-mace', 'Iron Mace', 'uncommon', 'positions', { shape: 'club', material: 'iron' }),
  w('hedge-spear', 'Hedge Spear', 'uncommon', 'endgames', { shape: 'spear', material: 'iron', trim: 'iron' }),
  w('arming-sword', 'Arming Sword', 'rare', 'openings', { shape: 'shortsword', material: 'steel', trim: 'iron' }),
  w('whetstone-blade', 'Whetstone Blade', 'rare', 'positions', { shape: 'longsword', material: 'steel', trim: 'leather' }),
  w('knights-sword', "Knight's Sword", 'epic', 'mastery', { shape: 'longsword', material: 'steel', trim: 'gold' }),
  w('greatsword', 'Greatsword', 'epic', 'positions', { shape: 'greatsword', material: 'steel', trim: 'crimson' }),
  w('nightfall', 'Nightfall', 'legendary', 'endgames', { shape: 'greatsword', material: 'obsidian', trim: 'gold' }),
  w('flameblade', 'Blade of the Board', 'legendary', 'positions', { shape: 'flameblade', material: 'steel', trim: 'gold' }, true),
  // Shields
  s('buckler', 'Wooden Buckler', 'common', 'endgames', { shape: 'buckler', material: 'wood', trim: 'iron' }),
  s('sellsword-shield', "Sellsword's Shield", 'uncommon', 'positions', { shape: 'striped', material: 'iron', trim: 'iron', emblem: RED }),
  s('rook-iron-shield', 'Rook-iron Shield', 'rare', 'endgames', { shape: 'heater', material: 'iron', trim: 'iron', emblem: DARK }),
  s('order-shield', 'Order Shield', 'epic', 'openings', { shape: 'heater', material: 'scholar', trim: 'gold', emblem: GOLD }),
  s('tower-shield', 'Tower Shield', 'epic', 'endgames', { shape: 'tower', material: 'obsidian', trim: 'crimson', emblem: RED }),
  s('kings-tower', "King's Tower", 'legendary', 'mastery', { shape: 'tower', material: 'gilded', trim: 'gold', emblem: '#2F4FA0' }),
  s('board-shield', 'Board Shield', 'legendary', 'endgames', { shape: 'board', material: 'gilded', trim: 'gold' }, true),
  // Cloaks: rent
  c('hedge-cape', 'Hedge Cape', 'common', { shape: 'cape', cloth: 'hedge' }),
  c('travellers-cloak', "Traveller's Cloak", 'uncommon', { shape: 'cloak', cloth: 'brown' }),
  c('royal-cloak', 'Royal Cloak', 'rare', { shape: 'cloak', cloth: 'royal' }),
  c('blood-cloak', 'Blood Cloak', 'epic', { shape: 'cloak', cloth: 'blood' }),
  c('ember-cloak', 'Ember Cloak', 'legendary', { shape: 'cloak', cloth: 'ember' }),
  c('flame-cloak', 'Cloak of Flame', 'legendary', { shape: 'flame', cloth: 'ember' }, true),
  // Boots: cheaper jumps
  b('worn-boots', 'Worn Boots', 'common', { trousers: 'padded', boots: 'wood' }),
  b('riding-boots', 'Riding Boots', 'uncommon', { trousers: 'leather', boots: 'leather' }),
  b('iron-sabatons', 'Iron Sabatons', 'rare', { trousers: 'iron', boots: 'iron', plated: true }),
  b('steel-sabatons', 'Steel Sabatons', 'epic', { trousers: 'steel', boots: 'steel', plated: true }),
  b('gilded-sabatons', 'Gilded Sabatons', 'legendary', { trousers: 'gilded', boots: 'gilded', plated: true }),
  // Auras: mastery
  au('embers', 'Embers', 'epic', 'embers'),
  au('radiance', 'Radiance', 'legendary', 'radiance', true),
  // Banners: openings
  bn('parchment-banner', 'Parchment Banner', 'common', 'parchment'),
  bn('hedge-banner', 'Hedge Banner', 'uncommon', 'hedge'),
  bn('board-banner', 'Board Banner', 'rare', 'board'),
  bn('royal-banner', 'Royal Banner', 'epic', 'royal'),
  bn('night-banner', 'Night Banner', 'epic', 'night'),
  bn('ember-banner', 'Ember Banner', 'legendary', 'ember', true),
  // Earned gear (2026-12-29): the old avatar's story skins, wings and crowns,
  // now worn by the knight (earnedGear.ts grants them to everyone who has them).
  { ...c('hunter-cloak', 'Olweni Hunter Cloak', 'rare', { shape: 'cloak', cloth: 'hunter' }), earned: { story: 'graegan' } },
  { ...a('angelic-robe', 'Angelic Robe', 'epic', 'mastery', { shape: 'robe', material: 'ivory', trim: 'gold' }), earned: { story: 'malluk' } },
  { ...a('oathkeeper-armor', 'Oathkeeper Armour', 'legendary', 'endgames', { shape: 'tabard', material: 'oath', trim: 'gold', cloth: 'violet', emblem: GOLD }), earned: { story: 'lady-imatra' } },
  { ...a('fallen-robe', 'Fallen Angel Robe', 'legendary', 'all', { shape: 'robe', material: 'fallen', trim: 'night' }), earned: { story: 'apollyon' } },
  { ...au('angel-wings', 'Angel Wings', 'epic', 'angel-wings'), earned: { story: 'malluk' } },
  { ...au('fallen-wings', 'Fallen Wings', 'legendary', 'fallen-wings'), earned: { story: 'apollyon' } },
  { ...h('crown', 'Crown', 'epic', 'positions', { shape: 'circlet', material: 'gilded', trim: 'gold' }), earned: { rung: 1000 } },
  { ...h('dispossessed-crown', 'Dispossessed Crown', 'legendary', 'all', { shape: 'circlet', material: 'obsidian', trim: 'crimson' }), earned: { story: 'apollyon' } },
  // Princess gear (2026-12-30): a Tiara on the Hamlet, a Gown in the Village,
  // and the Queen's Crown on a City crown square.
  h('tiara', 'Tiara', 'uncommon', 'endgames', { shape: 'tiara', material: 'steel', trim: 'iron', cloth: 'rose' }),
  a('princess-gown', 'Princess Gown', 'rare', 'openings', { shape: 'gown', material: 'rose', trim: 'gold' }),
  h('queens-crown', "Queen's Crown", 'legendary', 'positions', { shape: 'queen', material: 'gilded', trim: 'gold', cloth: 'ruby' }, true),
];

/** Item names by id, the English source for the `item` label family. */
export const ITEM_NAME: Record<string, string> = Object.fromEntries(ITEMS.map((i) => [i.id, i.name]));

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export function itemById(id: string): Item | undefined {
  return BY_ID.get(id);
}

/** The knight's look from what it wears (one item per slot; missing and hidden slots stay bare). */
/**
 * Upgrades show (walkthrough P10, 2027-01-02): a new look every third level.
 * Level 3 takes the trim one step up (rope, leather, iron, gold); the top
 * level (MAX_LEVEL) adds gold trim and a better material (wood and leather
 * to iron, iron to steel, steel to gilded; boots get plates). Rare metals,
 * cloth, cloaks, auras and banners keep their look. Pure: the art only.
 */
const TRIM_STEP: Partial<Record<Trim, Trim>> = { rope: 'leather', leather: 'iron', iron: 'gold' };
const MATERIAL_STEP: Partial<Record<Material, Material>> = { rags: 'padded', padded: 'leather', wood: 'iron', leather: 'iron', iron: 'steel', steel: 'gilded' };

export function lookTier(level: number): 0 | 1 | 2 {
  return level >= MAX_LEVEL ? 2 : level >= 3 ? 1 : 0;
}

function upTrim(t: Trim | undefined, tier: 1 | 2): Trim | undefined {
  if (tier === 2) return 'gold';
  return t ? (TRIM_STEP[t] ?? t) : 'iron';
}
function upMaterial(m: Material, tier: 1 | 2): Material {
  return tier === 2 ? (MATERIAL_STEP[m] ?? m) : m;
}

export function upgradedArt(item: Item, level = 1): Partial<Loadout> {
  const tier = lookTier(level);
  if (tier === 0) return item.art;
  const a = item.art;
  const out: Partial<Loadout> = { ...a };
  if (a.helm) out.helm = { ...a.helm, material: upMaterial(a.helm.material, tier), trim: upTrim(a.helm.trim, tier) };
  if (a.torso) out.torso = { ...a.torso, material: upMaterial(a.torso.material, tier), trim: upTrim(a.torso.trim, tier)! };
  if (a.weapon) out.weapon = { ...a.weapon, material: upMaterial(a.weapon.material, tier), trim: upTrim(a.weapon.trim, tier) };
  if (a.shield) out.shield = { ...a.shield, material: upMaterial(a.shield.material, tier), trim: upTrim(a.shield.trim, tier)! };
  if (a.legs) out.legs = { ...a.legs, boots: tier === 2 ? upMaterial(a.legs.boots, 2) : a.legs.boots, plated: tier === 2 ? true : a.legs.plated };
  return out;
}

/** The next level that changes this item's look, or null (maxed, or a cloak, aura or banner). */
export function nextLookLevel(item: Item, level: number): number | null {
  const base = JSON.stringify(upgradedArt(item, level));
  for (let lv = level + 1; lv <= MAX_LEVEL; lv++) if (lookTier(lv) > lookTier(level) && JSON.stringify(upgradedArt(item, lv)) !== base) return lv;
  return null;
}

/** Each owned item's level by id, for loadoutFor / PixelKnight (walkthrough P10). */
export function levelsOf(items: ReadonlyArray<{ id: string; level: number }>): Record<string, number> {
  return Object.fromEntries(items.map((i) => [i.id, i.level]));
}

/** `levels`: each worn item's level (the player's own knight), so upgrades show; missing = level 1. */
export function loadoutFor(equipped: readonly Item[], hidden: readonly Slot[] = [], levels?: Readonly<Record<string, number>>): Loadout {
  const l: Loadout = {
    helm: null,
    torso: { shape: 'tunic', material: 'rags', trim: 'rope' },
    legs: { trousers: 'rags', boots: 'leather' },
    weapon: null,
    shield: null,
    cloak: null,
    aura: null,
    banner: null,
  };
  for (const item of equipped) if (!hidden.includes(item.slot)) Object.assign(l, levels ? upgradedArt(item, levels[item.id] ?? 1) : item.art);
  return l;
}

/** Ids of the worn items the knight's picture shows (worn, and its slot not hidden). */
export function shownItemIds(items: ReadonlyArray<{ id: string; equipped: boolean }>, hidden: readonly Slot[] = []): string[] {
  return items.filter((i) => i.equipped && !hidden.includes(itemById(i.id)?.slot as Slot)).map((i) => i.id);
}

/** Cap on gold perks on any one payout; gear then adds to the streak and combo bonuses (src/lib/gold.ts, each with its own ceiling). */
export const MAX_GOLD_BONUS_PCT = 100;
export const MAX_JUMP_DISCOUNT_PCT = 50;

/** An item a player owns, at its blacksmith level. */
export interface Owned {
  item: Item;
  level: number;
}

/** Total perk per kind for what a knight wears (plain items count at level I). */
export function perkTotals(equipped: ReadonlyArray<Item | Owned>): Record<PerkKind, number> {
  const t: Record<PerkKind, number> = { positions: 0, endgames: 0, openings: 0, mastery: 0, all: 0, rent: 0, jumps: 0 };
  for (const e of equipped) {
    const { item, level } = 'item' in e ? e : { item: e, level: 1 };
    t[item.perk] += perkValue(item.perk, item.rarity, level);
  }
  t.jumps = Math.min(t.jumps, MAX_JUMP_DISCOUNT_PCT);
  return t;
}

/** Which gear perks raise each kind of payout ('all' raises every payout). */
const REASON_PERKS: Partial<Record<GoldReason, PerkKind[]>> = {
  practice: ['positions'],
  position: ['positions'],
  redemption: ['positions'],
  opening: ['openings'],
  endgame: ['endgames'],
  mastery: ['mastery'],
  endgame_mastery: ['endgames', 'mastery'],
};

/** Gear's bonus on one payout, as a fraction (0.12 = +12%), capped at MAX_GOLD_BONUS_PCT. */
export function goldBonusFor(reason: GoldReason, totals: Record<PerkKind, number>): number {
  const kinds = REASON_PERKS[reason] ?? [];
  const pct = totals.all + kinds.reduce((a, k) => a + totals[k], 0);
  return Math.min(MAX_GOLD_BONUS_PCT, pct) / 100;
}

/** Gear's bonus on every payout (the 'all' perk alone), as a fraction: what the "on all you earn" multiplier counts. */
export function allGoldBonus(totals: Record<PerkKind, number>): number {
  return Math.min(MAX_GOLD_BONUS_PCT, totals.all) / 100;
}
