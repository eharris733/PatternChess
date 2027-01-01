/**
 * Gold RPCs (2026-12-29, Baron phase 2). Drills, play-outs, course lessons
 * and first bot wins pay inside their own handlers (training.ts, courses.ts,
 * bots.ts). Here:
 * - `gold.state`: the balance, after paying what the player is owed once:
 *   back-pay for training done before gold existed, the purse of every
 *   rank they hold and of every Renown star past the top rank (src/lib/ranks.ts,
 *   judged on the server's own totals; a star is a 'rank' row, ref `renown:<n>`).
 *   `paid` lists what this call just paid, so the client can celebrate it.
 * - `gold.claimDaily({ localDate })`: the finished-plan bonus, checked
 *   against today's first-attempt positions and the player's goal.
 * - `gold.multiplier`: today's multiplier, part by part (gear, the streak the
 *   server counts, the combo it keeps), for the HUD chip and its popover.
 */
import { all, first } from '../db';
import { awardGold, goldBalance, multiplierState } from '../gold';
import { hasSupporterPerks } from '../supporterGrants';
import { adminRpc, badRequest, userRpc, type RpcRegistry } from './core';
import { trainingTotalsFor } from './profile';
import { backpay, rankPurse, type GoldReason } from '../../../src/lib/gold';
import { RENOWN_PURSE, rankFor } from '../../../src/lib/knightRanks';
import { FREE_MAX_POSITIONS } from '../../../src/lib/dailyGoal';

interface Paid {
  reason: GoldReason;
  amount: number;
  /** The rank number a purse was for. */
  rank?: number;
  /** The Renown star a purse was for (src/lib/ranks.ts). */
  renown?: number;
}

/** Renown purses paid per gold.state read at most (the rest wait for the next read). */
export const RENOWN_PURSES_PER_READ = 20;

/**
 * Lifetime first-try solves and masteries from before gold existed, for the
 * one-time back-pay. Solves the ledger already paid are taken off, so a player
 * who earned gold before their first read isn't paid twice for the same work
 * (the drill writes pay from the day the server ships, 2027-01-01, whichever
 * app reads the balance first). A mastery row is also that drill's solve.
 */
async function lifetime(db: D1Database, userId: string) {
  const row = await first<{ positions: number; openings: number; endgames: number; mastered: number }>(
    db,
    `SELECT
       (SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?1 AND kind = 'tactic') AS positions,
       (SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?1 AND kind = 'opening') AS openings,
       (SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?1 AND kind = 'endgame')
         + (SELECT coalesce(sum(times_correct), 0) FROM endgame_scenarios WHERE user_id = ?1)
         + (SELECT coalesce(sum(times_correct), 0) FROM endgame_practice WHERE user_id = ?1) AS endgames,
       (SELECT count(*) FROM blunders WHERE user_id = ?1 AND cycle_number >= 4)
         + (SELECT count(*) FROM endgame_scenarios WHERE user_id = ?1 AND cycle_number >= 4) AS mastered`,
    [userId],
  );
  const paid = new Map(
    (
      await all<{ reason: string; n: number }>(
        db,
        `SELECT reason, count(*) AS n FROM gold_ledger
          WHERE user_id = ? AND reason IN ('position', 'redemption', 'mastery', 'opening', 'endgame', 'endgame_mastery')
          GROUP BY reason`,
        [userId],
      )
    ).map((r) => [r.reason, Number(r.n)]),
  );
  const n = (...reasons: string[]) => reasons.reduce((sum, r) => sum + (paid.get(r) ?? 0), 0);
  const left = (total: number | undefined, done: number) => Math.max(0, Number(total ?? 0) - done);
  return {
    positions: left(row?.positions, n('position', 'redemption', 'mastery')),
    openings: left(row?.openings, n('opening')),
    endgames: left(row?.endgames, n('endgame', 'endgame_mastery')),
    mastered: left(row?.mastered, n('mastery', 'endgame_mastery')),
  };
}

/** A YYYY-MM-DD within two days of the server's UTC date (any timezone's today). */
export function argToday(args: Record<string, unknown>): string {
  const v = args.localDate;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest('localDate must be YYYY-MM-DD');
  const off = Math.abs(Date.parse(`${v}T12:00:00Z`) - Date.now());
  if (!Number.isFinite(off) || off > 2 * 86_400_000) throw badRequest('localDate is not today');
  return v;
}

/**
 * Pays what a player is owed once (back-pay, the purse of every rank held, the
 * Renown stars past the top rank). Idempotent: every payout has a fixed ref.
 * Run by gold.state on each read and by admin.goldBackfill for every account
 * at launch, so veterans who haven't opened this build are on Richest.
 */
export async function settleOwedGold(db: D1Database, userId: string) {
  const paid: Paid[] = [];
  const owed = backpay(await lifetime(db, userId));
  const back = await awardGold(db, userId, { reason: 'backpay', ref: 'v1', base: Math.max(owed, 0), multiply: false });
  if (back.amount > 0) paid.push({ reason: 'backpay', amount: back.amount });
  const rank = rankFor(await trainingTotalsFor(db, userId));
  for (let n = 2; n <= rank.number; n++) {
    const purse = await awardGold(db, userId, { reason: 'rank', ref: String(n), base: rankPurse(n), multiply: false });
    if (purse.amount > 0) paid.push({ reason: 'rank', amount: purse.amount, rank: n });
  }
  if (rank.renown > 0) {
    const had = new Set(
      (await all<{ ref: string }>(db, "SELECT ref FROM gold_ledger WHERE user_id = ? AND reason = 'rank' AND ref LIKE 'renown:%'", [userId])).map((r) => r.ref),
    );
    let budget = RENOWN_PURSES_PER_READ;
    for (let star = 1; star <= rank.renown && budget > 0; star++) {
      if (had.has(`renown:${star}`)) continue;
      budget--;
      const purse = await awardGold(db, userId, { reason: 'rank', ref: `renown:${star}`, base: RENOWN_PURSE, multiply: false });
      if (purse.amount > 0) paid.push({ reason: 'rank', amount: purse.amount, renown: star });
    }
  }
  return { rank, paid };
}

/** Accounts per admin.goldBackfill call (each takes a few statements). */
export const GOLD_BACKFILL_BATCH = 40;

export const handlers: RpcRegistry = {
  'gold.state': userRpc(async (ctx) => {
    const { rank, paid } = await settleOwedGold(ctx.db, ctx.user.id);
    return { balance: await goldBalance(ctx.db, ctx.user.id), rank: rank.number, renown: rank.renown, paid };
  }),

  /**
   * Back-pay for every account that has never read gold.state (no 'backpay'
   * ledger row), GOLD_BACKFILL_BATCH at a time in id order from `after`.
   * `dryRun: true` (the default) only lists who is owed what (back-pay and
   * rank purses; Renown stars are left to the player's own read). Call again
   * with `after: next` until `next` is null. The in-app back-pay notice shows
   * only for gold paid on the player's own read.
   */
  'admin.goldBackfill': adminRpc<{ dryRun?: boolean; after?: string }>(async (ctx, args) => {
    const dryRun = args?.dryRun !== false;
    const after = typeof args?.after === 'string' ? args.after : '';
    const ids = (
      await all<{ id: string }>(
        ctx.db,
        `SELECT p.id FROM profiles p
          WHERE p.id > ? AND NOT EXISTS (SELECT 1 FROM gold_ledger g WHERE g.user_id = p.id AND g.reason = 'backpay')
          ORDER BY p.id LIMIT ?`,
        [after, GOLD_BACKFILL_BATCH],
      )
    ).map((r) => r.id);
    const players: Array<{ userId: string; backpay: number; rank: number; gold: number }> = [];
    for (const id of ids) {
      if (dryRun) {
        const rank = rankFor(await trainingTotalsFor(ctx.db, id));
        let purses = 0;
        for (let n = 2; n <= rank.number; n++) purses += rankPurse(n);
        const owed = backpay(await lifetime(ctx.db, id));
        players.push({ userId: id, backpay: owed, rank: rank.number, gold: owed + purses });
      } else {
        const { rank, paid } = await settleOwedGold(ctx.db, id);
        players.push({ userId: id, backpay: paid.find((p) => p.reason === 'backpay')?.amount ?? 0, rank: rank.number, gold: paid.reduce((n, p) => n + p.amount, 0) });
      }
    }
    return {
      dryRun,
      players,
      gold: players.reduce((n, p) => n + p.gold, 0),
      next: ids.length === GOLD_BACKFILL_BATCH ? ids[ids.length - 1] : null,
    };
  }),

  'gold.claimDaily': userRpc<{ localDate: string }>(async (ctx, args) => {
    const localDate = argToday(args);
    const row = await first<{ attempted: number; goal: number | null }>(
      ctx.db,
      `SELECT
         (SELECT coalesce(sum(blunders_attempted), 0) FROM training_sessions WHERE user_id = ?1 AND local_date = ?2) AS attempted,
         (SELECT daily_positions_goal FROM profiles WHERE id = ?1) AS goal`,
      [ctx.user.id, localDate],
    );
    const goalRaw = Number(row?.goal ?? 10);
    const goal = (await hasSupporterPerks(ctx.db, ctx.user.id)) ? goalRaw : Math.min(goalRaw, FREE_MAX_POSITIONS);
    if (Number(row?.attempted ?? 0) < Math.max(1, goal)) return { gold: 0, balance: await goldBalance(ctx.db, ctx.user.id) };
    const paid = await awardGold(ctx.db, ctx.user.id, { reason: 'daily_plan', ref: localDate });
    return { gold: paid.amount, breakdown: paid.breakdown, balance: await goldBalance(ctx.db, ctx.user.id) };
  }),

  'gold.multiplier': userRpc(async (ctx) => multiplierState(ctx.db, ctx.user.id)),
};
