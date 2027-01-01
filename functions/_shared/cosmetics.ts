/**
 * Buying themes and piece sets with gold, for the iOS app (2027-01-01; prices
 * in src/lib/cosmeticShop.ts). Buying is one more way to get an item: path,
 * achievement and Baron unlocks stay free and client-checked as they are on
 * the website today, so nothing here refuses a pick.
 *
 * The website's own shop (feat/baron stack) replaces this file. Until then
 * nobody is grandfathered: that runs once per player, and running it early
 * would miss what they unlock for free in the meantime.
 */
import { all, batch, nowIso, stmt, uuid } from './db';
import { shopKey, type ShopKind } from '../../src/lib/cosmeticShop';

/** The player's bought items as `<kind>:<id>` keys. */
export async function ownedCosmetics(db: D1Database, userId: string): Promise<Set<string>> {
  const rows = await all<{ kind: ShopKind; item_id: string }>(db, 'SELECT kind, item_id FROM owned_cosmetics WHERE user_id = ?', [userId]);
  return new Set(rows.map((r) => shopKey(r.kind, r.item_id)));
}

export type BuyResult = { ok: true; charged: number } | { ok: false; reason: 'short' };

/**
 * Charge and ownership in one batch: the charge only when the balance covers
 * it, ownership only when the charge row exists. An owned item costs nothing.
 */
export async function buyCosmetic(db: D1Database, userId: string, kind: ShopKind, id: string, price: number): Promise<BuyResult> {
  const ref = shopKey(kind, id);
  if ((await ownedCosmetics(db, userId)).has(ref)) return { ok: true, charged: 0 };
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
  if (!charged && !(await ownedCosmetics(db, userId)).has(ref)) return { ok: false, reason: 'short' };
  return { ok: true, charged: charged ? price : 0 };
}
