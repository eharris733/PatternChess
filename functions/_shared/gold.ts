/**
 * Paying gold (2026-12-29, Baron phase 2). The rules are the pure
 * src/lib/gold.ts; this writes them to D1's `gold_ledger`. Every payout names
 * its event (`reason` + `ref`), and (user_id, reason, ref) is unique, so a
 * retried write never pays twice. Barons (`hasSupporterPerks`: a Stripe,
 * App Store or referral-grant subscription) get double. Worn gear raises
 * the payouts its perks name (`equipmentBonusPct`, src/lib/equipment.ts).
 * Spending (map jumps, the blacksmith) is a negative row written by
 * `spendGold`, guarded so the balance can never go below zero.
 */
import { all, first, nowIso, run, scalar, uuid } from './db';
import { hasSupporterPerks } from './supporterGrants';
import { GOLD_RATES, payout, type GoldReason } from '../../src/lib/gold';
import { goldBonusFor, itemById, perkTotals, type Owned } from '../../src/lib/equipment';

/** The gear a player wears, at its levels (unknown ids are skipped). */
export async function wornItems(db: D1Database, userId: string): Promise<Owned[]> {
  const rows = await all<{ item_id: string; level: number }>(db, 'SELECT item_id, level FROM armory_items WHERE user_id = ? AND equipped = 1', [userId]);
  return rows.flatMap((r) => {
    const item = itemById(r.item_id);
    return item ? [{ item, level: Number(r.level) || 1 }] : [];
  });
}

/** Worn gear's bonus on one kind of payout, as a fraction (0..1). */
export async function equipmentBonusPct(db: D1Database, userId: string, reason: GoldReason): Promise<number> {
  return goldBonusFor(reason, perkTotals(await wornItems(db, userId)));
}

/**
 * Spends `cost` gold for one event, once, only if the balance covers it (one
 * statement, so two jumps at once can't both spend the same coins). A cost of
 * 0 still writes its row, so every claim has one. Returns whether it was paid
 * now; false when the balance is short or this event was already paid.
 */
export async function spendGold(db: D1Database, userId: string, event: { reason: GoldReason; ref: string; cost: number }): Promise<boolean> {
  const cost = Math.max(0, Math.round(event.cost));
  const res = await run(
    db,
    `INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT coalesce(sum(amount), 0) FROM gold_ledger WHERE user_id = ?) >= ?
     ON CONFLICT (user_id, reason, ref) DO NOTHING`,
    [uuid(), userId, -cost, cost, event.reason, event.ref, nowIso(), userId, cost],
  );
  return (res.changes ?? 0) > 0;
}

export interface GoldPaid {
  /** Gold that landed (0 when this event had already paid). */
  amount: number;
  reason: GoldReason;
}

/**
 * Pays `base` gold for one event, once. `multiply: false` pays the base as is
 * (back-pay and rank purses aren't doubled). Returns what landed.
 */
export async function awardGold(
  db: D1Database,
  userId: string,
  event: { reason: GoldReason; ref: string; base?: number; multiply?: boolean },
): Promise<GoldPaid> {
  const base = event.base ?? GOLD_RATES[event.reason as keyof typeof GOLD_RATES] ?? 0;
  if (base <= 0) return { amount: 0, reason: event.reason };
  const amount =
    event.multiply === false
      ? base
      : payout(base, { baron: await hasSupporterPerks(db, userId), bonusPct: await equipmentBonusPct(db, userId, event.reason) });
  const row = await first<{ amount: number }>(
    db,
    `INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, reason, ref) DO NOTHING
     RETURNING amount`,
    [uuid(), userId, amount, base, event.reason, event.ref, nowIso()],
  );
  return { amount: row?.amount ?? 0, reason: event.reason };
}

/** The player's gold: the sum of their ledger. */
export async function goldBalance(db: D1Database, userId: string): Promise<number> {
  return Number((await scalar<number>(db, 'SELECT coalesce(sum(amount), 0) FROM gold_ledger WHERE user_id = ?', [userId])) ?? 0);
}
