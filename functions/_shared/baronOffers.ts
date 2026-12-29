import { all, first, nowIso, run, scalar } from './db';
import { FOUNDER_SEATS, LIFETIME_CAP, type BaronOffers } from '../../src/lib/baronOffers';
import { isAdminEmail } from '../../src/auth/admin';

/**
 * Lifetime Barons and founder seats (d1/migrations/0036_baron_offers.sql,
 * rules in src/lib/baronOffers.ts). Every count is per livemode: the preview
 * shares the production database but pays in Stripe test mode, and a test
 * payment must never take one of the real 25 or 100.
 */

/** A live Stripe secret or restricted key (test keys contain `_test_`). */
export function isLiveStripeKey(key: string | undefined): boolean {
  return /^(sk|rk)_live_/.test(key ?? '');
}

const flag = (live: boolean) => (live ? 1 : 0);

/** Lifetime places taken in a mode: paid, plus started checkouts still holding theirs. */
export async function lifetimeTaken(db: D1Database, live: boolean, now = nowIso()): Promise<number> {
  return (
    (await scalar<number>(
      db,
      `SELECT count(*) FROM lifetime_barons
        WHERE livemode = ? AND (status = 'paid' OR (status = 'pending' AND reserved_until > ?))`,
      [flag(live), now],
    )) ?? 0
  );
}

/**
 * Holds one of the LIFETIME_CAP places for `userId` until `reservedUntil`, in
 * one statement (D1 runs writes one at a time, so two buyers can't both take
 * the last place). The player's own earlier hold doesn't count against them.
 * False when the offer is sold out or they already paid.
 */
export async function reserveLifetime(
  db: D1Database,
  { userId, live, reservedUntil, now = nowIso() }: { userId: string; live: boolean; reservedUntil: string; now?: string },
): Promise<boolean> {
  const meta = await run(
    db,
    `INSERT INTO lifetime_barons (user_id, livemode, status, reserved_until, created_at)
     SELECT ?1, ?2, 'pending', ?3, ?4
      WHERE (SELECT count(*) FROM lifetime_barons
              WHERE livemode = ?2 AND user_id <> ?1
                AND (status = 'paid' OR (status = 'pending' AND reserved_until > ?4))) < ?5
     ON CONFLICT (user_id) DO UPDATE SET
       status = 'pending', livemode = excluded.livemode, reserved_until = excluded.reserved_until,
       checkout_session_id = NULL, revoked_at = NULL
      WHERE lifetime_barons.status <> 'paid'`,
    [userId, flag(live), reservedUntil, now, LIFETIME_CAP],
  );
  return (meta.changes ?? 0) > 0;
}

export async function attachLifetimeSession(db: D1Database, userId: string, sessionId: string): Promise<void> {
  await run(db, `UPDATE lifetime_barons SET checkout_session_id = ? WHERE user_id = ? AND status = 'pending'`, [sessionId, userId]);
}

/**
 * A bank payment (ACH and the like) completes Checkout unpaid and settles days
 * later: keep the buyer's place until then, so the 26th can't take it.
 */
export async function holdLifetimeUntil(db: D1Database, userId: string, until: string): Promise<void> {
  await run(db, `UPDATE lifetime_barons SET reserved_until = ? WHERE user_id = ? AND status = 'pending'`, [until, userId]);
}

/** Lets a place go at once (the Checkout Session couldn't be created, or a bank payment failed). */
export async function releaseLifetime(db: D1Database, userId: string): Promise<void> {
  await run(db, `DELETE FROM lifetime_barons WHERE user_id = ? AND status = 'pending'`, [userId]);
}

/**
 * Records a paid Lifetime checkout. True only the first time (Stripe may send
 * the event twice). Pays even if the hold had lapsed: the money arrived.
 */
export async function markLifetimePaid(
  db: D1Database,
  p: {
    userId: string;
    live: boolean;
    sessionId: string;
    paymentIntentId: string | null;
    amountCents: number | null;
    currency: string | null;
    now?: string;
  },
): Promise<boolean> {
  const now = p.now ?? nowIso();
  const meta = await run(
    db,
    `INSERT INTO lifetime_barons
       (user_id, livemode, status, checkout_session_id, payment_intent_id, amount_cents, currency, created_at, paid_at)
     VALUES (?1, ?2, 'paid', ?3, ?4, ?5, ?6, ?7, ?7)
     ON CONFLICT (user_id) DO UPDATE SET
       status = 'paid', livemode = excluded.livemode, checkout_session_id = excluded.checkout_session_id,
       payment_intent_id = excluded.payment_intent_id, amount_cents = excluded.amount_cents,
       currency = excluded.currency, paid_at = excluded.paid_at, reserved_until = NULL, revoked_at = NULL
      WHERE lifetime_barons.status <> 'paid'`,
    [p.userId, flag(p.live), p.sessionId, p.paymentIntentId, p.amountCents, p.currency, now],
  );
  return (meta.changes ?? 0) > 0;
}

/** A chargeback on a Lifetime payment ends it. Returns whose it was, or null. */
export async function revokeLifetimeByPaymentIntent(db: D1Database, paymentIntentId: string, now = nowIso()): Promise<string | null> {
  const userId = await scalar<string>(
    db,
    `SELECT user_id FROM lifetime_barons WHERE payment_intent_id = ? AND status = 'paid'`,
    [paymentIntentId],
  );
  if (!userId) return null;
  await run(db, `UPDATE lifetime_barons SET status = 'revoked', revoked_at = ? WHERE user_id = ?`, [now, userId]);
  return userId;
}

/** Paid Lifetime Baron (either mode: a test purchase gives a test account its perks, like a test subscription). */
export async function isLifetimeBaron(db: D1Database, userId: string): Promise<boolean> {
  return (await scalar<number>(db, `SELECT 1 FROM lifetime_barons WHERE user_id = ? AND status = 'paid'`, [userId])) === 1;
}

/** The Lifetime Barons among `userIds` (leaderboard marks). */
export async function lifetimeBaronsAmong(db: D1Database, userIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += 90) {
    const group = ids.slice(i, i + 90);
    const rows = await all<{ user_id: string }>(
      db,
      `SELECT user_id FROM lifetime_barons WHERE status = 'paid' AND user_id IN (${group.map(() => '?').join(', ')})`,
      group,
    );
    for (const r of rows) out.add(r.user_id);
  }
  return out;
}

export type SeatSource = 'stripe' | 'lifetime' | 'apple' | 'grant';

/**
 * Gives `userId` the next founder seat in this mode if any of the
 * FOUNDER_SEATS are left, once. Admins never take one. Returns the player's
 * seat (new or earlier), or null.
 */
export async function claimFounderSeat(
  db: D1Database,
  { userId, live, source, now = nowIso() }: { userId: string; live: boolean; source: SeatSource; now?: string },
): Promise<number | null> {
  const email = await scalar<string>(db, 'SELECT email FROM user WHERE id = ?', [userId]);
  if (isAdminEmail(email)) return null;
  await run(
    db,
    `INSERT INTO founder_seats (user_id, livemode, seat, source, claimed_at)
     SELECT ?1, ?2, COALESCE(MAX(seat), 0) + 1, ?3, ?4 FROM founder_seats WHERE livemode = ?2
     HAVING COALESCE(MAX(seat), 0) < ?5
     ON CONFLICT DO NOTHING`,
    [userId, flag(live), source, now, FOUNDER_SEATS],
  );
  return scalar<number>(db, 'SELECT seat FROM founder_seats WHERE user_id = ?', [userId]);
}

export interface FounderSeat {
  seat: number;
  call_done_at: string | null;
  diagnosis_sent_at: string | null;
}

export async function founderSeatOf(db: D1Database, userId: string): Promise<FounderSeat | null> {
  return first<FounderSeat>(db, 'SELECT seat, call_done_at, diagnosis_sent_at FROM founder_seats WHERE user_id = ?', [userId]);
}

/** The public counts behind "N of 100 founder seats left" and "N of 25 left". */
export async function baronOffers(db: D1Database, live: boolean, now = nowIso()): Promise<BaronOffers> {
  const [seats, lifetime] = await Promise.all([
    scalar<number>(db, 'SELECT count(*) FROM founder_seats WHERE livemode = ?', [flag(live)]),
    lifetimeTaken(db, live, now),
  ]);
  return {
    founderSeatsLeft: Math.max(0, FOUNDER_SEATS - (seats ?? 0)),
    lifetimeLeft: Math.max(0, LIFETIME_CAP - lifetime),
  };
}

/** Stripe statuses that carry the perks (supporters.ts PERK_STATUSES; no Stripe import here). */
const PERK_STATUS_SQL = "('active', 'trialing', 'past_due')";

export interface BackfilledSeat {
  seat: number;
  userId: string;
  source: SeatSource;
  /** When they first became a Baron by that source (the order seats go out in). */
  since: string;
}

export interface SeatBackfill {
  /** Seats given (or, on a dry run, that would be), in seat order. */
  given: BackfilledSeat[];
  /** Current Barons without a seat left over once the 100 ran out. */
  unseated: number;
  /** Seats left in this mode afterwards. */
  left: number;
}

/**
 * Gives founder seats to every current Baron who has none, in the order they
 * first became Barons: paying Stripe subscribers (`first_supported_at`),
 * Lifetime Barons (`paid_at`), App Store subscribers (their first
 * subscription) and players with a running supporter grant (their first
 * grant, source 'grant'). One player counts once, by their earliest source.
 * Idempotent (a seated player is skipped), never past FOUNDER_SEATS, admins
 * never take one (like claimFounderSeat). Seats are numbered after the ones
 * already taken in this mode. `dryRun` writes nothing.
 *
 * Stripe rows carry no mode (the preview's test subscribers share the table),
 * so a live run counts every Stripe subscriber in a perk status: review the
 * dry run first.
 */
export async function backfillFounderSeats(
  db: D1Database,
  { live, dryRun = false, now = nowIso() }: { live: boolean; dryRun?: boolean; now?: string },
): Promise<SeatBackfill> {
  const candidates = await all<{ user_id: string; source: SeatSource; since: string; email: string | null }>(
    db,
    `SELECT c.user_id, c.source, c.since, u.email FROM (
       SELECT user_id, 'stripe' AS source, COALESCE(first_supported_at, created_at) AS since
         FROM supporters WHERE status IN ${PERK_STATUS_SQL}
       UNION ALL
       SELECT user_id, 'lifetime', COALESCE(paid_at, created_at)
         FROM lifetime_barons WHERE status = 'paid' AND livemode = ?1
       UNION ALL
       SELECT a.user_id, 'apple', min(a.created_at)
         FROM apple_subscriptions a
        WHERE (a.environment = 'Production') = (?1 = 1)
          AND EXISTS (SELECT 1 FROM apple_subscriptions r
                       WHERE r.user_id = a.user_id AND r.revoked_at IS NULL AND r.expires_at > ?2
                         AND (r.environment = 'Production') = (?1 = 1))
        GROUP BY a.user_id
       UNION ALL
       SELECT g.user_id, 'grant', min(g.created_at)
         FROM supporter_grants g
        WHERE EXISTS (SELECT 1 FROM supporter_grants r
                       WHERE r.user_id = g.user_id AND r.starts_at <= ?2 AND r.ends_at > ?2)
        GROUP BY g.user_id
     ) c
     JOIN user u ON u.id = c.user_id
     WHERE NOT EXISTS (SELECT 1 FROM founder_seats f WHERE f.user_id = c.user_id)`,
    [flag(live), now],
  );
  // Earliest source per player, then everyone in the order they became Barons.
  const first = new Map<string, { source: SeatSource; since: string }>();
  for (const c of candidates) {
    if (isAdminEmail(c.email)) continue;
    const had = first.get(c.user_id);
    if (!had || c.since < had.since) first.set(c.user_id, { source: c.source, since: c.since });
  }
  const queue = [...first.entries()]
    .map(([userId, v]) => ({ userId, ...v }))
    .sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : a.userId < b.userId ? -1 : 1));

  const taken = (await scalar<number>(db, 'SELECT COALESCE(MAX(seat), 0) FROM founder_seats WHERE livemode = ?', [flag(live)])) ?? 0;
  const given: BackfilledSeat[] = [];
  let next = taken + 1;
  for (const c of queue) {
    if (next > FOUNDER_SEATS) break;
    if (dryRun) {
      given.push({ seat: next++, ...c });
      continue;
    }
    // The same guarded insert as claimFounderSeat, so a payment landing mid-run can't share a number.
    const meta = await run(
      db,
      `INSERT INTO founder_seats (user_id, livemode, seat, source, claimed_at)
       SELECT ?1, ?2, COALESCE(MAX(seat), 0) + 1, ?3, ?4 FROM founder_seats WHERE livemode = ?2
       HAVING COALESCE(MAX(seat), 0) < ?5
       ON CONFLICT DO NOTHING`,
      [c.userId, flag(live), c.source, now, FOUNDER_SEATS],
    );
    if ((meta.changes ?? 0) === 0) continue;
    const seat = (await scalar<number>(db, 'SELECT seat FROM founder_seats WHERE user_id = ?', [c.userId])) ?? next;
    given.push({ seat, ...c });
    next = seat + 1;
  }
  return { given, unseated: queue.length - given.length, left: Math.max(0, FOUNDER_SEATS - (next - 1)) };
}
