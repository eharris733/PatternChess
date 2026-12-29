import { adminRpc, argBool, argString, badRequest, publicRpc, type RpcRegistry } from './core';
import { all, nowIso, run } from '../db';
import { backfillFounderSeats, baronOffers, isLiveStripeKey } from '../baronOffers';
import { publicLabel } from './leaderboard';

/** Whether this deployment charges real money (its Stripe key), so counts read the matching mode. */
function liveMode(env: unknown): boolean {
  return isLiveStripeKey((env as { STRIPE_SECRET_KEY?: string }).STRIPE_SECRET_KEY);
}

interface SeatRow {
  seat: number;
  user_id: string;
  source: string;
  claimed_at: string;
  call_done_at: string | null;
  diagnosis_sent_at: string | null;
  email: string | null;
  contact_email: string | null;
  lichess_username: string | null;
  chesscom_username: string | null;
  display_name: string | null;
}

export const handlers: RpcRegistry = {
  /**
   * The live counts behind "N of 100 founder seats left" and "N of 25
   * Lifetime places left" (public: the paywall and /supporter show them signed
   * out too). Counts only this deployment's payment mode.
   */
  'baron.offers': publicRpc(async (ctx) => baronOffers(ctx.db, liveMode(ctx.env))),

  /**
   * The founder seats in this deployment's payment mode, in seat order, with
   * the address to write to (a confirmed contact address wins; a Lichess
   * placeholder counts as none) and what's been done for each.
   */
  'admin.founderSeats': adminRpc(async (ctx) => {
    const rows = await all<SeatRow>(
      ctx.db,
      `SELECT f.seat, f.user_id, f.source, f.claimed_at, f.call_done_at, f.diagnosis_sent_at,
              u.email, p.contact_email, p.lichess_username, p.chesscom_username, p.display_name
         FROM founder_seats f
         JOIN user u ON u.id = f.user_id
         LEFT JOIN profiles p ON p.id = f.user_id
        WHERE f.livemode = ?
        ORDER BY f.seat`,
      [liveMode(ctx.env) ? 1 : 0],
    );
    return rows.map((r) => ({
      seat: r.seat,
      userId: r.user_id,
      label: publicLabel(r),
      email: r.contact_email || (r.email && !r.email.endsWith('@lichess.invalid') ? r.email : null),
      source: r.source,
      claimedAt: r.claimed_at,
      callDoneAt: r.call_done_at,
      diagnosisSentAt: r.diagnosis_sent_at,
    }));
  }),

  /**
   * Founder seats for the Barons who became Barons before seats existed
   * (or through a grant): every current Baron without a seat, in the order
   * they first became one, up to the 100 (backfillFounderSeats). Idempotent;
   * `dryRun: true` lists who would get which seat and writes nothing. This
   * deployment's payment mode, like every count here.
   */
  'admin.backfillFounderSeats': adminRpc<{ dryRun?: boolean }>(async (ctx, args) => {
    const dryRun = args?.dryRun === true;
    const res = await backfillFounderSeats(ctx.db, { live: liveMode(ctx.env), dryRun });
    const ids = res.given.map((g) => g.userId);
    const labels = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 90) {
      const group = ids.slice(i, i + 90);
      const rows = await all<{ id: string; lichess_username: string | null; chesscom_username: string | null; display_name: string | null }>(
        ctx.db,
        `SELECT id, lichess_username, chesscom_username, display_name FROM profiles WHERE id IN (${group.map(() => '?').join(', ')})`,
        group,
      );
      for (const r of rows) labels.set(r.id, publicLabel(r));
    }
    return { ...res, dryRun, given: res.given.map((g) => ({ ...g, label: labels.get(g.userId) ?? 'Player' })) };
  }),

  /** Ticks off (or un-ticks) a seat's call or diagnosis. */
  'admin.markFounderPerk': adminRpc<{ userId: string; perk: string; done: boolean }>(async (ctx, args) => {
    const userId = argString(args, 'userId');
    const perk = argString(args, 'perk');
    const done = argBool(args, 'done');
    const column = perk === 'call' ? 'call_done_at' : perk === 'diagnosis' ? 'diagnosis_sent_at' : null;
    if (!column) throw badRequest('perk must be call or diagnosis');
    await run(ctx.db, `UPDATE founder_seats SET ${column} = ? WHERE user_id = ?`, [done ? nowIso() : null, userId]);
    return { ok: true };
  }),
};
