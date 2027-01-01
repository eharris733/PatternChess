/**
 * Paying gold (2026-12-29, Baron phase 2). The rules are the pure
 * src/lib/gold.ts; this writes them to D1's `gold_ledger`. Every payout names
 * its event (`reason` + `ref`), and (user_id, reason, ref) is unique, so a
 * retried write never pays twice. Barons (`hasSupporterPerks`: a Stripe,
 * App Store or referral-grant subscription) get double. Equipment bonuses
 * arrive in phase 3 (`equipmentBonusPct`).
 */
import { first, nowIso, scalar, uuid } from './db';
import { hasSupporterPerks } from './supporterGrants';
import { GOLD_RATES, payout, type GoldReason } from '../../src/lib/gold';

/** Equipment's gold bonus for a player (0..1). Phase 3 reads the equipped items. */
export async function equipmentBonusPct(_db: D1Database, _userId: string): Promise<number> {
  return 0;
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
      : payout(base, { baron: await hasSupporterPerks(db, userId), bonusPct: await equipmentBonusPct(db, userId) });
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
