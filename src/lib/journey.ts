/**
 * The knight's journey: maps of squares your knight claims by jumping a
 * knight's move at a time, paying gold. Pure data + rules, shared by the
 * client and the server (journey.claim re-checks every jump).
 *
 * - You stand on one square. You may jump to any square a knight's move
 *   away. An unclaimed square costs its price and gives its prize; a claimed
 *   one is free to land on (that's how you travel back across a map).
 * - Your first jump on the first map is free (the tutorial's jump).
 * - Crown squares open only for Barons.
 * - The gate square, the far corner, opens the next map.
 * - Prizes are laid out by knight-distance from the start: the nearest
 *   squares hold the cheapest prizes, the far ones the best.
 */
import { itemById, type Item } from './equipment';
import { ESTATES } from './armoryArt';

export type Prize =
  | { type: 'item'; id: string }
  | { type: 'estate'; id: 'mill' | 'farm' | 'market' | 'keep' }
  | { type: 'gold'; amount: number }
  | { type: 'freeze' }
  | { type: 'hammer' }
  | { type: 'book' }
  | { type: 'gate' };

export interface Square {
  sq: string;
  prize: Prize;
  cost: number;
  crown: boolean;
  /** Knight moves from the start square. */
  dist: number;
}

export interface JourneyMap {
  id: 'hamlet' | 'village' | 'city' | 'kingdom';
  name: string;
  size: number;
  start: string;
  /** The square whose claim opens the next map (null on the last). */
  gate: string | null;
  squares: Record<string, Square>;
}

const FILES = 'abcdefgh';
export const sqName = (x: number, y: number) => `${FILES[x]}${y + 1}`;
export const sqXY = (sq: string): [number, number] => [FILES.indexOf(sq[0]), Number(sq.slice(1)) - 1];

const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;

export function knightMoves(sq: string, size: number): string[] {
  const [x, y] = sqXY(sq);
  return KNIGHT_STEPS.map(([dx, dy]) => [x + dx, y + dy])
    .filter(([a, b]) => a >= 0 && a < size && b >= 0 && b < size)
    .map(([a, b]) => sqName(a, b));
}

function distances(start: string, size: number): Map<string, number> {
  const d = new Map([[start, 0]]);
  const q = [start];
  while (q.length) {
    const cur = q.shift()!;
    for (const n of knightMoves(cur, size))
      if (!d.has(n)) {
        d.set(n, d.get(cur)! + 1);
        q.push(n);
      }
  }
  return d;
}

const RARITY_COST: Record<Item['rarity'], number> = { common: 1, uncommon: 1.4, rare: 1.9, epic: 2.6, legendary: 3.5 };
const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);
/** What an ordinary purse pays, as a share of its square's cost (below 1: a purse never pays for itself). */
export const PURSE_RETURN = 0.6;

function prizeWeight(p: Prize): number {
  switch (p.type) {
    case 'item':
      return RARITY_COST[itemById(p.id)!.rarity];
    case 'estate':
      return { mill: 1.6, farm: 2.2, market: 3, keep: 4 }[p.id];
    case 'gold':
      return 0.8;
    case 'freeze':
      return 1.2;
    case 'hammer':
      return 1.3;
    case 'book':
      return 1;
    case 'gate':
      return 2.5;
  }
}

interface MapSpec {
  id: JourneyMap['id'];
  name: string;
  size: number;
  start: string;
  base: number;
  growth: number;
  /** Prizes for the ordinary squares, nearest first. */
  pool: Prize[];
  /** Crown squares and what they hold. */
  crowns: Record<string, Prize>;
  last?: boolean;
}

const item = (id: string): Prize => ({ type: 'item', id });
const estate = (id: 'mill' | 'farm' | 'market' | 'keep'): Prize => ({ type: 'estate', id });
const purse: Prize = { type: 'gold', amount: 0 };
const freeze: Prize = { type: 'freeze' };
const hammer: Prize = { type: 'hammer' };
// Book squares will open path articles once some are approved; until then they hold a hammer.
const book: Prize = hammer;
const times = (n: number, p: Prize) => Array<Prize>(n).fill(p);

// Bases retuned ×1.35 on 2026-12-29 for the streak and combo multipliers
// (journey.test.ts paces the Hamlet for a typical Regular player).
const SPECS: MapSpec[] = [
  {
    id: 'hamlet',
    name: 'Hamlet',
    size: 5,
    start: 'b1',
    base: 75,
    growth: 0.3,
    crowns: { e3: item('crown-helm'), a5: item('ember-banner') },
    pool: [
      item('straw-hood'),
      estate('mill'),
      item('cudgel'),
      item('patched-tunic'),
      item('buckler'),
      purse,
      item('hedge-cape'),
      item('worn-boots'),
      freeze,
      item('parchment-banner'),
      item('kettle-hat'),
      // e2: a purse until 2026-12-30 (squares are keyed by name, so a claimed e2 keeps its gold).
      item('tiara'),
      item('iron-mace'),
      estate('farm'),
      item('scholars-hood'),
      book,
      item('sellsword-shield'),
      purse,
      item('travellers-cloak'),
      freeze,
      item('hedge-banner'),
    ],
  },
  {
    id: 'village',
    name: 'Village',
    size: 6,
    start: 'a1',
    base: 120,
    growth: 0.22,
    crowns: { f2: item('flame-cloak'), c6: item('radiance'), d3: estate('keep') },
    pool: [
      item('leather-jerkin'),
      item('gambeson'),
      estate('mill'),
      item('hedge-spear'),
      purse,
      item('riding-boots'),
      item('mail-coif'),
      purse,
      estate('farm'),
      item('hauberk'),
      freeze,
      item('arming-sword'),
      purse,
      item('great-helm'),
      book,
      item('cuirass'),
      estate('market'),
      purse,
      item('rook-iron-shield'),
      item('whetstone-blade'),
      // e4: a purse until 2026-12-30.
      item('princess-gown'),
      hammer,
      item('royal-cloak'),
      purse,
      item('iron-sabatons'),
      freeze,
      estate('farm'),
      book,
      item('board-banner'),
      purse,
      purse,
    ],
  },
  {
    id: 'city',
    name: 'City',
    size: 7,
    start: 'd1',
    base: 245,
    growth: 0.16,
    // b7 held a crown purse until 2026-12-30.
    crowns: { a4: item('flameblade'), g4: item('board-shield'), d5: estate('keep'), b7: item('queens-crown') },
    pool: [
      item('plumed-helm'),
      estate('market'),
      item('knights-sword'),
      hammer,
      item('order-tabard'),
      purse,
      item('order-shield'),
      estate('farm'),
      item('horned-helm'),
      purse,
      freeze,
      item('greatsword'),
      hammer,
      item('blood-cloak'),
      book,
      item('juggernaut-plate'),
      purse,
      estate('market'),
      item('tower-shield'),
      hammer,
      item('steel-sabatons'),
      purse,
      item('embers'),
      freeze,
      estate('mill'),
      item('royal-banner'),
      hammer,
      purse,
      book,
      item('night-banner'),
      purse,
      hammer,
      estate('keep'),
      purse,
      freeze,
      book,
      purse,
      hammer,
      purse,
      purse,
      purse,
      purse,
      purse,
    ],
  },
  {
    id: 'kingdom',
    name: 'Kingdom',
    size: 8,
    start: 'e1',
    base: 470,
    growth: 0.12,
    last: true,
    crowns: { a8: item('radiant-plate'), h5: estate('keep'), c4: hammer, f6: hammer, d8: { type: 'gold', amount: 0 } },
    pool: [
      hammer,
      estate('market'),
      item('champions-helm'),
      purse,
      hammer,
      item('kingsguard-plate'),
      estate('keep'),
      book,
      item('nightfall'),
      hammer,
      purse,
      freeze,
      item('kings-tower'),
      hammer,
      estate('market'),
      purse,
      book,
      item('ember-cloak'),
      hammer,
      purse,
      freeze,
      estate('keep'),
      item('gilded-sabatons'),
      book,
      ...times(10, hammer),
      book,
      freeze,
      ...times(21, purse),
    ],
  },
];

function build(spec: MapSpec): JourneyMap {
  const d = distances(spec.start, spec.size);
  const all = [...d.keys()].filter((s) => s !== spec.start);
  // The gate (or the last map's throne) is the farthest square from the start.
  const far = [...all].sort((a, b) => d.get(b)! - d.get(a)! || b.localeCompare(a))[0];
  const ordinary = all.filter((s) => s !== far && !(s in spec.crowns)).sort((a, b) => d.get(a)! - d.get(b)! || a.localeCompare(b));
  if (ordinary.length !== spec.pool.length) throw new Error(`journey: ${spec.id} has ${ordinary.length} squares for ${spec.pool.length} prizes`);
  const squares: Record<string, Square> = {};
  const place = (sq: string, prize: Prize, crown: boolean) => {
    const dist = d.get(sq)!;
    const cost = round5(spec.base * (1 + spec.growth * (dist - 1)) * prizeWeight(prize));
    // A purse pays less than its square costs (audit 4.2: 130 for 80 made purses free gold);
    // it's worth taking on the way to a prize. A crown purse stays a Baron's treat.
    const p = prize.type === 'gold' ? { type: 'gold' as const, amount: round5(cost * (crown ? 3 : PURSE_RETURN)) } : prize;
    squares[sq] = { sq, prize: p, cost, crown, dist };
  };
  ordinary.forEach((sq, i) => place(sq, spec.pool[i], false));
  for (const [sq, prize] of Object.entries(spec.crowns)) place(sq, prize, true);
  place(far, spec.last ? { type: 'gold', amount: 0 } : { type: 'gate' }, false);
  squares[spec.start] = { sq: spec.start, prize: { type: 'gold', amount: 0 }, cost: 0, crown: false, dist: 0 };
  return { id: spec.id, name: spec.name, size: spec.size, start: spec.start, gate: spec.last ? null : far, squares };
}

export const JOURNEY_MAPS: readonly JourneyMap[] = SPECS.map(build);

/** Each map's board colours (light and dark squares, the ground around it). */
export const MAP_LOOK: Record<JourneyMap['id'], { light: string; dark: string; ground: string }> = {
  hamlet: { light: '#D6E4A8', dark: '#A8C474', ground: '#EEF2DA' },
  village: { light: '#EFDDB4', dark: '#CFA866', ground: '#F6EBD2' },
  city: { light: '#DCDFE3', dark: '#A7AEB7', ground: '#ECEEF0' },
  kingdom: { light: '#E9DFC3', dark: '#8A9BC8', ground: '#EEF0F7' },
};

/** Map names by id, the English source for the `journeyMap` label family. */
export const JOURNEY_MAP_NAME: Record<string, string> = Object.fromEntries(SPECS.map((s) => [s.id, s.name]));
/** Estate names by id, the English source for the `estate` label family. */
export const ESTATE_NAME: Record<string, string> = { mill: 'Mill', farm: 'Farm', market: 'Market', keep: 'Keep' };

export function mapById(id: string): JourneyMap | undefined {
  return JOURNEY_MAPS.find((m) => m.id === id);
}

/** A jump's price after the boots' discount (the first jump of the journey is free). */
export function jumpCost(square: Square, discountPct: number, firstJump: boolean): number {
  if (firstJump) return 0;
  return round5(square.cost * (1 - Math.min(discountPct, 50) / 100));
}

export type ClaimCheck = { ok: true; cost: number } | { ok: false; reason: 'not_a_knight_move' | 'claimed' | 'baron_only' | 'short'; cost: number };

export interface JourneyState {
  at: string;
  claimed: ReadonlySet<string>;
  gold: number;
  baron: boolean;
  discountPct: number;
  /** No square claimed yet anywhere: the next jump is free. */
  firstJump: boolean;
}

/** Can the knight on `state.at` jump to `sq` and claim it now? */
export function checkJump(map: JourneyMap, state: JourneyState, sq: string): ClaimCheck {
  const square = map.squares[sq];
  const cost = square ? jumpCost(square, state.discountPct, state.firstJump) : 0;
  if (!square || !knightMoves(state.at, map.size).includes(sq)) return { ok: false, reason: 'not_a_knight_move', cost };
  if (state.claimed.has(sq) || sq === map.start) return { ok: false, reason: 'claimed', cost: 0 };
  if (square.crown && !state.baron) return { ok: false, reason: 'baron_only', cost };
  if (state.gold < cost) return { ok: false, reason: 'short', cost };
  return { ok: true, cost };
}

/** Rent per day of each estate (src/lib/armoryArt.ts ESTATES). */
export const ESTATE_RENT: Record<string, number> = Object.fromEntries(ESTATES.map((e) => [e.id, e.rent]));

/** Rent a set of claimed squares pays per training day, before perks. */
export function rentPerDay(claimed: ReadonlyArray<{ map: string; square: string }>): number {
  let sum = 0;
  for (const c of claimed) {
    const p = mapById(c.map)?.squares[c.square]?.prize;
    if (p?.type === 'estate') sum += ESTATE_RENT[p.id] ?? 0;
  }
  return sum;
}

/** A map is open when it's the first, or the map before it has its gate claimed. */
export function mapOpen(mapId: string, claimed: ReadonlyArray<{ map: string; square: string }>): boolean {
  const i = JOURNEY_MAPS.findIndex((m) => m.id === mapId);
  if (i < 0) return false;
  if (i === 0) return true;
  const prev = JOURNEY_MAPS[i - 1];
  return claimed.some((c) => c.map === prev.id && c.square === prev.gate);
}

/** Days of rent owed: since the last collection, at most RENT_HOLD_DAYS (a first collection pays one day). */
export const RENT_HOLD_DAYS = 7;
export function rentDays(lastCollected: string | null, today: string): number {
  if (!lastCollected) return 1;
  const d = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${lastCollected}T12:00:00Z`)) / 86_400_000);
  return Math.max(0, Math.min(RENT_HOLD_DAYS, d));
}

export type JumpOptionKind = 'go' | 'short' | 'locked' | 'closed' | 'travel';
export interface JumpOption {
  sq: string;
  kind: JumpOptionKind;
  cost: number;
  square: Square;
}

/**
 * Every square a knight's move from where the knight stands, and what the
 * player can do with it now. The board's glow and the "Your next jumps" list
 * both come from this, sorted: affordable first, cheapest first.
 */
export function jumpOptions(
  map: JourneyMap,
  view: { at: string; claimed: readonly string[]; open: boolean },
  ctx: { gold: number; baron: boolean; discountPct: number; firstJump: boolean },
): JumpOption[] {
  const claimed = new Set(view.claimed);
  const order: Record<JumpOptionKind, number> = { go: 0, short: 1, locked: 2, closed: 3, travel: 4 };
  return knightMoves(view.at, map.size)
    .map((sq): JumpOption => {
      const square = map.squares[sq];
      if (claimed.has(sq) || sq === map.start) return { sq, kind: 'travel', cost: 0, square };
      const cost = jumpCost(square, ctx.discountPct, ctx.firstJump);
      if (!view.open) return { sq, kind: 'closed', cost, square };
      if (square.crown && !ctx.baron) return { sq, kind: 'locked', cost, square };
      if (ctx.gold < cost) return { sq, kind: 'short', cost, square };
      return { sq, kind: 'go', cost, square };
    })
    .sort((a, b) => order[a.kind] - order[b.kind] || a.cost - b.cost);
}

/** The cheapest unclaimed jump open to the player now (null when none): "N gold to your next jump". */
export function cheapestJump(options: readonly JumpOption[]): JumpOption | null {
  return options.filter((o) => o.kind === 'go' || o.kind === 'short').sort((a, b) => a.cost - b.cost)[0] ?? null;
}
