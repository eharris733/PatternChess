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
import { badRequest, userRpc, type RpcRegistry, type UserRpcContext } from './core';
import { trainingTotalsFor } from './profile';
import { backpay, rankPurse, type GoldReason } from '../../../src/lib/gold';
import { RENOWN_PURSE, rankFor } from '../../../src/lib/ranks';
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

/** Lifetime first-try solves and masteries, for the one-time back-pay. */
async function lifetime(ctx: UserRpcContext) {
  const row = await first<{ positions: number; openings: number; endgames: number; mastered: number }>(
    ctx.db,
    `SELECT
       (SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?1 AND kind = 'tactic') AS positions,
       (SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?1 AND kind = 'opening') AS openings,
       (SELECT coalesce(sum(times_correct), 0) FROM blunders WHERE user_id = ?1 AND kind = 'endgame')
         + (SELECT coalesce(sum(times_correct), 0) FROM endgame_scenarios WHERE user_id = ?1)
         + (SELECT coalesce(sum(times_correct), 0) FROM endgame_practice WHERE user_id = ?1) AS endgames,
       (SELECT count(*) FROM blunders WHERE user_id = ?1 AND cycle_number >= 4)
         + (SELECT count(*) FROM endgame_scenarios WHERE user_id = ?1 AND cycle_number >= 4) AS mastered`,
    [ctx.user.id],
  );
  return {
    positions: Number(row?.positions ?? 0),
    openings: Number(row?.openings ?? 0),
    endgames: Number(row?.endgames ?? 0),
    mastered: Number(row?.mastered ?? 0),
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

export const handlers: RpcRegistry = {
  'gold.state': userRpc(async (ctx) => {
    const paid: Paid[] = [];
    const owed = backpay(await lifetime(ctx));
    const back = await awardGold(ctx.db, ctx.user.id, { reason: 'backpay', ref: 'v1', base: Math.max(owed, 0), multiply: false });
    if (back.amount > 0) paid.push({ reason: 'backpay', amount: back.amount });
    const rank = rankFor(await trainingTotalsFor(ctx.db, ctx.user.id));
    for (let n = 2; n <= rank.number; n++) {
      const purse = await awardGold(ctx.db, ctx.user.id, { reason: 'rank', ref: String(n), base: rankPurse(n), multiply: false });
      if (purse.amount > 0) paid.push({ reason: 'rank', amount: purse.amount, rank: n });
    }
    if (rank.renown > 0) {
      const had = new Set(
        (await all<{ ref: string }>(ctx.db, "SELECT ref FROM gold_ledger WHERE user_id = ? AND reason = 'rank' AND ref LIKE 'renown:%'", [ctx.user.id])).map((r) => r.ref),
      );
      let budget = RENOWN_PURSES_PER_READ;
      for (let star = 1; star <= rank.renown && budget > 0; star++) {
        if (had.has(`renown:${star}`)) continue;
        budget--;
        const purse = await awardGold(ctx.db, ctx.user.id, { reason: 'rank', ref: `renown:${star}`, base: RENOWN_PURSE, multiply: false });
        if (purse.amount > 0) paid.push({ reason: 'rank', amount: purse.amount, renown: star });
      }
    }
    return { balance: await goldBalance(ctx.db, ctx.user.id), rank: rank.number, renown: rank.renown, paid };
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
