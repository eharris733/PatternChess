/**
 * The cosmetics shop on the server (2026-12-30; prices in src/lib/cosmeticShop.ts).
 *
 * - `grandfatherCosmetics`: once per player, writes what they had under the
 *   old unlock rules as owned (`source = 'grandfather'`): items of the path
 *   rungs their training before COSMETICS_SHOP_SINCE reached, of achievements
 *   they had recorded before then (or the server can verify, until then), and
 *   whatever sold item they are wearing (so a Baron who wore any theme keeps
 *   it). `profiles.cosmetics_grandfathered_at` marks the run.
 * - `buyCosmetic`: the price comes off the ledger (a negative 'cosmetic' row,
 *   ref `<kind>:<id>`, only when the balance covers it) and the item is owned,
 *   in one batch. Buying twice charges once.
 * - `assertCanWear`: profile.update refuses a sold item the player doesn't own.
 */
import { all, batch, first, nowIso, stmt, uuid } from './db';
import { forbidden } from './rpc/core';
import {
  COSMETICS_SHOP_SINCE,
  cosmeticPrice,
  legacyOwned,
  shopKey,
  type ShopKind,
} from '../../src/lib/cosmeticShop';
import { payableAchievements } from './achievementGold';

/** profiles columns that wear a sold item, and its kind. */
const WORN_COLUMNS: Readonly<Record<string, ShopKind>> = { theme: 'theme', piece_set: 'pieceSet', flair: 'flair' };

/** Writes the player's grandfathered items once. Returns how many it granted (0 when it already ran). */
export async function grandfatherCosmetics(db: D1Database, userId: string, now: Date = new Date()): Promise<number> {
  const p = await first<{ theme: string | null; piece_set: string | null; flair: string | null; done: string | null }>(
    db,
    'SELECT theme, piece_set, flair, cosmetics_grandfathered_at AS done FROM profiles WHERE id = ?',
    [userId],
  );
  if (!p || p.done) return 0;
  const beforeCutoff = now.toISOString() < COSMETICS_SHOP_SINCE;
  const [trained, recorded, verified] = await Promise.all([
    first<{ n: number }>(
      db,
      'SELECT coalesce(sum(blunders_attempted), 0) AS n FROM training_sessions WHERE user_id = ? AND started_at < ?',
      [userId, COSMETICS_SHOP_SINCE],
    ),
    all<{ achievement_id: string }>(
      db,
      'SELECT achievement_id FROM user_achievements WHERE user_id = ? AND earned_at < ?',
      [userId, COSMETICS_SHOP_SINCE],
    ),
    beforeCutoff ? payableAchievements(db, userId) : Promise.resolve([] as string[]),
  ]);
  const achievements = new Set([...recorded.map((r) => r.achievement_id), ...verified]);
  const items = legacyOwned(Number(trained?.n ?? 0) || 0, achievements);
  for (const [col, kind] of Object.entries(WORN_COLUMNS)) {
    const id = p[col as 'theme' | 'piece_set' | 'flair'];
    if (id && cosmeticPrice(kind, id) != null) items.push({ kind, id });
  }
  const at = nowIso();
  const res = await batch(db, [
    ...items.map((i) =>
      stmt(db, "INSERT OR IGNORE INTO owned_cosmetics (user_id, kind, item_id, source, acquired_at) VALUES (?, ?, ?, 'grandfather', ?)", [
        userId,
        i.kind,
        i.id,
        at,
      ]),
    ),
    stmt(db, 'UPDATE profiles SET cosmetics_grandfathered_at = ? WHERE id = ? AND cosmetics_grandfathered_at IS NULL', [at, userId]),
  ]);
  return res.slice(0, items.length).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

/** The player's owned sold items as `<kind>:<id>` keys (grandfathering first). */
export async function ownedCosmetics(db: D1Database, userId: string): Promise<Set<string>> {
  await grandfatherCosmetics(db, userId);
  const rows = await all<{ kind: ShopKind; item_id: string }>(db, 'SELECT kind, item_id FROM owned_cosmetics WHERE user_id = ?', [userId]);
  return new Set(rows.map((r) => shopKey(r.kind, r.item_id)));
}

export type BuyResult = { ok: true; charged: number } | { ok: false; reason: 'short' };

/**
 * Buys one sold item: charge and ownership in one batch, the charge only when
 * the balance covers it, ownership only when the charge row exists. An item
 * already owned (bought or grandfathered) costs nothing.
 */
export async function buyCosmetic(db: D1Database, userId: string, kind: ShopKind, id: string, price: number): Promise<BuyResult> {
  const owned = await ownedCosmetics(db, userId);
  if (owned.has(shopKey(kind, id))) return { ok: true, charged: 0 };
  const ref = shopKey(kind, id);
  const at = nowIso();
  const res = await batch(db, [
    stmt(
      db,
      `INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at)
       SELECT ?, ?, ?, ?, 'cosmetic', ?, ?
       WHERE (SELECT coalesce(sum(amount), 0) FROM gold_ledger WHERE user_id = ?) >= ?
       ON CONFLICT (user_id, reason, ref) DO NOTHING`,
      [uuid(), userId, -price, price, ref, at, userId, price],
    ),
    stmt(
      db,
      `INSERT OR IGNORE INTO owned_cosmetics (user_id, kind, item_id, source, acquired_at)
       SELECT ?, ?, ?, 'bought', ?
       WHERE EXISTS (SELECT 1 FROM gold_ledger WHERE user_id = ? AND reason = 'cosmetic' AND ref = ?)`,
      [userId, kind, id, at, userId, ref],
    ),
  ]);
  const charged = (res[0]?.meta?.changes ?? 0) > 0;
  const nowOwned = charged || (res[1]?.meta?.changes ?? 0) > 0;
  if (!nowOwned) return { ok: false, reason: 'short' };
  return { ok: true, charged: charged ? price : 0 };
}

/** Throws 403 `not_owned` when a profile patch wears a sold item the player doesn't own. */
export async function assertCanWear(db: D1Database, userId: string, patch: Record<string, unknown>): Promise<void> {
  const wanted = Object.entries(WORN_COLUMNS).flatMap(([col, kind]) => {
    const v = patch[col];
    return typeof v === 'string' && cosmeticPrice(kind, v) != null ? [shopKey(kind, v)] : [];
  });
  if (wanted.length === 0) return;
  const owned = await ownedCosmetics(db, userId);
  if (wanted.some((k) => !owned.has(k))) throw forbidden('Buy it with gold first', 'not_owned');
}
