/**
 * The cosmetics shop (2026-12-30): themes, piece sets and flair titles are
 * bought with gold. Pure and shared: the server (functions/_shared/cosmetics.ts)
 * charges and guards from these prices, the pickers show them.
 *
 * - Free for everyone: the original five themes, the classic pieces, and every
 *   item not listed here.
 * - Story rewards (The Lord of the Board's piece sets, boards and titles) and
 *   the Baron titles are never sold: the story and the barony grant them
 *   (src/lib/rewards.ts, src/lib/flair.ts).
 * - Grandfathering: whatever a player had unlocked under the old rules (a path
 *   rung, an achievement) or wore when the shop opened stays theirs
 *   (`LEGACY_UNLOCKS`, judged on the server once per player).
 */
import type { BoardTheme } from './themeIds';
import type { PieceSet } from './pieceSets';

export type ShopKind = 'theme' | 'pieceSet' | 'flair';
export const SHOP_KINDS: readonly ShopKind[] = ['theme', 'pieceSet', 'flair'];

/** Prices in gold, by desirability. A daily plan pays roughly 75 gold a day. */
export const THEME_PRICES: Partial<Record<BoardTheme, number>> = {
  walnut: 250,
  slate: 400,
  rose: 500,
  tournament: 600,
  midnight: 900,
};

export const PIECE_SET_PRICES: Partial<Record<PieceSet, number>> = {
  chessnut: 300,
  rhosgfx: 400,
  sticker: 500,
  fantasy: 600,
  celtic: 750,
  spatial: 900,
};

export const FLAIR_PRICES: Readonly<Record<string, number>> = {
  regular: 200,
  committed: 300,
  theorist: 400,
  'endgame-medic': 400,
  unstoppable: 600,
  clockwork: 700,
  'pattern-master': 800,
  grinder: 1000,
};

const PRICES: Record<ShopKind, Readonly<Record<string, number | undefined>>> = {
  theme: THEME_PRICES,
  pieceSet: PIECE_SET_PRICES,
  flair: FLAIR_PRICES,
};

/** The gold price of an item, or null when it isn't sold (free, or granted another way). */
export function cosmeticPrice(kind: ShopKind, id: string | null | undefined): number | null {
  if (!id) return null;
  return PRICES[kind]?.[id] ?? null;
}

export function isShopKind(v: unknown): v is ShopKind {
  return typeof v === 'string' && (SHOP_KINDS as readonly string[]).includes(v);
}

/** The ledger ref and owned-set key of one item. */
export function shopKey(kind: ShopKind, id: string): string {
  return `${kind}:${id}`;
}

/** Every item for sale, cheapest first within a kind. */
export function shopItems(): { kind: ShopKind; id: string; price: number }[] {
  return SHOP_KINDS.flatMap((kind) =>
    Object.entries(PRICES[kind])
      .filter((e): e is [string, number] => typeof e[1] === 'number')
      .map(([id, price]) => ({ kind, id, price }))
      .sort((a, b) => a.price - b.price),
  );
}

/**
 * How the sold items used to unlock (path rungs and achievements, before
 * 2026-12-30). Only for grandfathering: a player who met one of these when the
 * shop opened owns the item.
 */
export const LEGACY_UNLOCKS: readonly ({ kind: ShopKind; id: string } & ({ rung: number } | { achievement: string }))[] = [
  { kind: 'theme', id: 'walnut', rung: 10 },
  { kind: 'theme', id: 'tournament', rung: 100 },
  { kind: 'theme', id: 'midnight', rung: 500 },
  { kind: 'theme', id: 'rose', achievement: 'streak-30' },
  { kind: 'theme', id: 'slate', achievement: 'opening-master-10' },
  { kind: 'pieceSet', id: 'chessnut', rung: 25 },
  { kind: 'pieceSet', id: 'fantasy', rung: 200 },
  { kind: 'pieceSet', id: 'sticker', rung: 350 },
  { kind: 'pieceSet', id: 'celtic', rung: 750 },
  { kind: 'pieceSet', id: 'spatial', rung: 1000 },
  { kind: 'pieceSet', id: 'rhosgfx', achievement: 'master-50' },
  { kind: 'flair', id: 'regular', achievement: 'streak-7' },
  { kind: 'flair', id: 'unstoppable', achievement: 'streak-30' },
  { kind: 'flair', id: 'clockwork', achievement: 'active-days-100' },
  { kind: 'flair', id: 'committed', achievement: 'time-10h' },
  { kind: 'flair', id: 'grinder', achievement: 'time-50h' },
  { kind: 'flair', id: 'theorist', achievement: 'opening-master-10' },
  { kind: 'flair', id: 'endgame-medic', achievement: 'endgame-rescue-5' },
  { kind: 'flair', id: 'pattern-master', achievement: 'master-50' },
];

/**
 * Training that counts toward the old rung unlocks: sessions started before
 * this moment. Set at or after the day the shop ships, so nobody who reached a
 * rung under the old rules loses its item.
 */
export const COSMETICS_SHOP_SINCE = '2027-01-15T00:00:00.000Z';

/** What a player owns from the old rules: `trained` positions before the cutoff, `achievements` held. */
export function legacyOwned(trained: number, achievements: ReadonlySet<string>): { kind: ShopKind; id: string }[] {
  return LEGACY_UNLOCKS.filter((u) => ('rung' in u ? trained >= u.rung : achievements.has(u.achievement))).map(({ kind, id }) => ({ kind, id }));
}

/** A picker tile's state. `short` = gold still needed. */
export type ShopStatus =
  | { state: 'free' }
  | { state: 'owned'; price: number }
  | { state: 'buy'; price: number }
  | { state: 'short'; price: number; short: number };

export function shopStatus(kind: ShopKind, id: string, owned: ReadonlySet<string>, balance: number): ShopStatus {
  const price = cosmeticPrice(kind, id);
  if (price == null) return { state: 'free' };
  if (owned.has(shopKey(kind, id))) return { state: 'owned', price };
  return balance >= price ? { state: 'buy', price } : { state: 'short', price, short: price - Math.max(0, balance) };
}
