import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from './auth';
import type { AppEnv } from './db';
import {
  baronOffers,
  backfillFounderSeats,
  claimFounderSeat,
  isLiveStripeKey,
  lifetimeTaken,
  markLifetimePaid,
  holdLifetimeUntil,
  releaseLifetime,
  reserveLifetime,
  revokeLifetimeByPaymentIntent,
} from './baronOffers';
import { hasSupporterPerks } from './supporterGrants';
import { supporterBadges } from './rpc/leaderboard';
import { handlers as baronHandlers } from './rpc/baron';
import { handlers as profileHandlers } from './rpc/profile';
import { openTestD1, type TestD1 } from './rpc/testD1';
import { FOUNDER_SEATS, LIFETIME_CAP } from '../../src/lib/baronOffers';
import { ADMIN_EMAILS } from '../../src/auth/admin';

let db: TestD1;
const NOW = '2026-12-29T12:00:00.000Z';
const LATER = '2026-12-29T12:40:00.000Z';
const PAST = '2026-12-29T11:00:00.000Z';

function addUser(id: string, email = `${id}@example.com`) {
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, email, NOW, NOW);
  db.sqlite
    .prepare('INSERT INTO profiles (id, referral_code, email_unsub_token, created_at, lichess_username) VALUES (?, ?, ?, ?, ?)')
    .run(id, `rc-${id}`, `tok-${id}`, NOW, `${id}-li`);
}

const user = (id: string): SessionUser => ({ id, email: `${id}@example.com`, name: id, image: null, provider: 'google' });

function ctx(u: SessionUser | null, live = true) {
  return {
    db,
    env: { DB: db, STRIPE_SECRET_KEY: live ? 'rk_live_x' : 'sk_test_x' } as unknown as AppEnv,
    user: u,
    request: new Request('https://x'),
    waitUntil: () => {},
  };
}

beforeEach(async () => {
  db = await openTestD1();
});
afterEach(() => db.close());

describe('Lifetime places', () => {
  it('holds one place per buyer and stops at the cap', async () => {
    for (let i = 0; i < LIFETIME_CAP; i++) {
      addUser(`u${i}`);
      expect(await reserveLifetime(db, { userId: `u${i}`, live: true, reservedUntil: LATER, now: NOW })).toBe(true);
    }
    addUser('late');
    expect(await reserveLifetime(db, { userId: 'late', live: true, reservedUntil: LATER, now: NOW })).toBe(false);
    // A buyer retrying their own checkout keeps their place.
    expect(await reserveLifetime(db, { userId: 'u3', live: true, reservedUntil: LATER, now: NOW })).toBe(true);
    // Test-mode buyers never take a live place.
    expect(await reserveLifetime(db, { userId: 'late', live: false, reservedUntil: LATER, now: NOW })).toBe(true);
    expect((await baronOffers(db, true, NOW)).lifetimeLeft).toBe(0);
  });

  it('frees an expired or released hold, never a paid one', async () => {
    addUser('a');
    addUser('b');
    await reserveLifetime(db, { userId: 'a', live: true, reservedUntil: PAST, now: '2026-12-29T10:00:00.000Z' });
    expect(await lifetimeTaken(db, true, NOW)).toBe(0);
    await reserveLifetime(db, { userId: 'b', live: true, reservedUntil: LATER, now: NOW });
    await releaseLifetime(db, 'b');
    expect(await lifetimeTaken(db, true, NOW)).toBe(0);

    expect(await markLifetimePaid(db, { userId: 'a', live: true, sessionId: 'cs_1', paymentIntentId: 'pi_1', amountCents: 25000, currency: 'usd', now: NOW })).toBe(true);
    // Stripe may send the event twice: recorded once.
    expect(await markLifetimePaid(db, { userId: 'a', live: true, sessionId: 'cs_1', paymentIntentId: 'pi_1', amountCents: 25000, currency: 'usd', now: NOW })).toBe(false);
    await releaseLifetime(db, 'a');
    expect(await reserveLifetime(db, { userId: 'a', live: true, reservedUntil: LATER, now: NOW })).toBe(false);
    expect(await lifetimeTaken(db, true, NOW)).toBe(1);
  });

  it('keeps the place of a bank payment until it settles', async () => {
    addUser('a');
    await reserveLifetime(db, { userId: 'a', live: true, reservedUntil: LATER, now: NOW });
    await holdLifetimeUntil(db, 'a', '2027-01-05T12:00:00.000Z');
    // Long after the checkout's own expiry, the place is still held.
    expect(await lifetimeTaken(db, true, '2027-01-02T12:00:00.000Z')).toBe(1);
    // A failed bank payment lets it go.
    await releaseLifetime(db, 'a');
    expect(await lifetimeTaken(db, true, '2027-01-02T12:00:00.000Z')).toBe(0);
  });

  it('gives perks and the Baron mark until a dispute revokes them', async () => {
    addUser('a');
    expect(await hasSupporterPerks(db, 'a')).toBe(false);
    await markLifetimePaid(db, { userId: 'a', live: true, sessionId: 'cs_1', paymentIntentId: 'pi_1', amountCents: 25000, currency: 'usd' });
    expect(await hasSupporterPerks(db, 'a')).toBe(true);
    expect((await supporterBadges(db, ['a'])).get('a')).toBe('supporter');
    const mine = (await profileHandlers['supporters.mine'].handler(ctx(user('a')), {})) as Record<string, unknown>;
    expect(mine.lifetime).toBe(true);

    expect(await revokeLifetimeByPaymentIntent(db, 'pi_other')).toBeNull();
    expect(await revokeLifetimeByPaymentIntent(db, 'pi_1')).toBe('a');
    expect(await hasSupporterPerks(db, 'a')).toBe(false);
  });
});

describe('founder seats', () => {
  it('numbers the first 100 Barons once each, per payment mode, and never an admin', async () => {
    addUser('a');
    addUser('b');
    addUser('admin', ADMIN_EMAILS[0]);
    expect(await claimFounderSeat(db, { userId: 'a', live: true, source: 'stripe' })).toBe(1);
    expect(await claimFounderSeat(db, { userId: 'a', live: true, source: 'lifetime' })).toBe(1);
    expect(await claimFounderSeat(db, { userId: 'admin', live: true, source: 'stripe' })).toBeNull();
    expect(await claimFounderSeat(db, { userId: 'b', live: false, source: 'stripe' })).toBe(1);
    expect(await baronOffers(db, true)).toEqual({ founderSeatsLeft: FOUNDER_SEATS - 1, lifetimeLeft: LIFETIME_CAP });
    expect(await baronOffers(db, false)).toEqual({ founderSeatsLeft: FOUNDER_SEATS - 1, lifetimeLeft: LIFETIME_CAP });
  });

  it('stops at seat 100', async () => {
    for (let i = 1; i <= FOUNDER_SEATS; i++) {
      addUser(`s${i}`);
      expect(await claimFounderSeat(db, { userId: `s${i}`, live: true, source: 'stripe' })).toBe(i);
    }
    addUser('late');
    expect(await claimFounderSeat(db, { userId: 'late', live: true, source: 'stripe' })).toBeNull();
    expect((await baronOffers(db, true)).founderSeatsLeft).toBe(0);
  });

  it('lists seats for the founders and ticks perks off', async () => {
    addUser('a');
    await claimFounderSeat(db, { userId: 'a', live: true, source: 'apple' });
    const admin = { ...user('boss'), email: ADMIN_EMAILS[0] };
    const list = async () => (await baronHandlers['admin.founderSeats'].handler(ctx(admin), {})) as Record<string, unknown>[];
    expect(await list()).toMatchObject([{ seat: 1, userId: 'a', label: 'a-li', email: 'a@example.com', source: 'apple', callDoneAt: null }]);
    await baronHandlers['admin.markFounderPerk'].handler(ctx(admin), { userId: 'a', perk: 'call', done: true });
    expect((await list())[0].callDoneAt).toEqual(expect.any(String));
    await expect(baronHandlers['admin.markFounderPerk'].handler(ctx(admin), { userId: 'a', perk: 'nap', done: true })).rejects.toMatchObject({ status: 400 });
    // The test deployment sees only test seats.
    expect(await baronHandlers['admin.founderSeats'].handler(ctx(admin, false), {})).toEqual([]);
    const mine = (await profileHandlers['supporters.mine'].handler(ctx(user('a')), {})) as Record<string, unknown>;
    expect(mine.founder_seat).toMatchObject({ seat: 1, diagnosis_sent_at: null });
  });

  it('answers the public counts in the deployment mode', async () => {
    expect(await baronHandlers['baron.offers'].handler(ctx(null), {})).toEqual({ founderSeatsLeft: FOUNDER_SEATS, lifetimeLeft: LIFETIME_CAP });
    expect(isLiveStripeKey('rk_live_abc')).toBe(true);
    expect(isLiveStripeKey('sk_test_abc')).toBe(false);
    expect(isLiveStripeKey(undefined)).toBe(false);
  });
});

describe('founder seat backfill', () => {
  const T = (d: number) => `2026-12-${String(d).padStart(2, '0')}T10:00:00.000Z`;
  const admin = { ...user('boss'), email: ADMIN_EMAILS[0] };

  function stripe(id: string, status: string, firstSupported: string | null) {
    db.sqlite
      .prepare('INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, `cus_${id}`, status, firstSupported, T(1));
  }
  function grant(id: string, created: string, startsAt: string, endsAt: string) {
    db.sqlite
      .prepare('INSERT INTO supporter_grants (id, user_id, source, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(`g-${id}-${created}`, id, 'comp', startsAt, endsAt, created);
  }
  function apple(id: string, env: string, created: string, expires: string, revoked: string | null = null) {
    db.sqlite
      .prepare(
        `INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, environment, last_transaction_id, expires_at, revoked_at, created_at, updated_at)
         VALUES (?, ?, 'baron', ?, ?, ?, ?, ?, ?)`,
      )
      .run(`ot-${id}-${env}`, id, env, `t-${id}`, expires, revoked, created, created);
  }
  const seats = () =>
    db.sqlite.prepare('SELECT user_id, seat, source, livemode FROM founder_seats ORDER BY livemode DESC, seat').all() as {
      user_id: string;
      seat: number;
      source: string;
      livemode: number;
    }[];

  it('seats every current Baron in the order they became one, once, after the seats already taken', async () => {
    for (const id of ['paid', 'lapsed', 'life', 'iphone', 'iphoneTest', 'granted', 'oldGrant', 'seated', 'both', 'admin']) addUser(id);
    db.sqlite.prepare("UPDATE user SET email = ? WHERE id = 'admin'").run(ADMIN_EMAILS[0]);
    // Seat 1 is already taken by a payment after the seats launched.
    expect(await claimFounderSeat(db, { userId: 'seated', live: true, source: 'stripe', now: T(28) })).toBe(1);
    stripe('seated', 'active', T(27));
    stripe('paid', 'active', T(5));
    stripe('lapsed', 'canceled', T(2)); // not a Baron any more
    stripe('admin', 'active', T(1)); // admins never take one
    await markLifetimePaid(db, { userId: 'life', live: true, sessionId: 'cs_l', paymentIntentId: 'pi_l', amountCents: 25000, currency: 'usd', now: T(7) });
    apple('iphone', 'Production', T(6), T(31));
    apple('iphoneTest', 'Sandbox', T(3), T(31)); // a TestFlight purchase never takes a live seat
    grant('granted', T(4), T(4), T(31));
    grant('oldGrant', T(3), T(3), T(10)); // ended: not a Baron now
    // Both a grant and a subscription: counts once, from the earlier.
    stripe('both', 'active', T(8));
    grant('both', T(2), T(2), T(31));

    const now = T(29);
    const dry = await backfillFounderSeats(db, { live: true, dryRun: true, now });
    expect(dry.given.map((g) => [g.userId, g.seat, g.source])).toEqual([
      ['both', 2, 'grant'],
      ['granted', 3, 'grant'],
      ['paid', 4, 'stripe'],
      ['iphone', 5, 'apple'],
      ['life', 6, 'lifetime'],
    ]);
    expect(seats()).toHaveLength(1); // a dry run writes nothing

    const res = await backfillFounderSeats(db, { live: true, now });
    expect(res.given).toEqual(dry.given);
    expect(res.left).toBe(FOUNDER_SEATS - 6);
    expect(seats().map((s) => [s.user_id, s.seat, s.source])).toEqual([
      ['seated', 1, 'stripe'],
      ['both', 2, 'grant'],
      ['granted', 3, 'grant'],
      ['paid', 4, 'stripe'],
      ['iphone', 5, 'apple'],
      ['life', 6, 'lifetime'],
    ]);
    // Idempotent.
    expect((await backfillFounderSeats(db, { live: true, now })).given).toEqual([]);
    // The test mode numbers its own seats: the sandbox subscriber and the Stripe rows (which carry no mode).
    const test = await backfillFounderSeats(db, { live: false, dryRun: true, now });
    expect(test.given.map((g) => g.userId)).toEqual(['iphoneTest']);
  });

  it('never goes past seat 100', async () => {
    for (let i = 1; i <= FOUNDER_SEATS - 2; i++) {
      addUser(`s${i}`);
      await claimFounderSeat(db, { userId: `s${i}`, live: true, source: 'stripe' });
    }
    for (const [i, id] of ['x', 'y', 'z'].entries()) {
      addUser(id);
      stripe(id, 'active', T(i + 1));
    }
    const res = await backfillFounderSeats(db, { live: true, now: T(29) });
    expect(res.given.map((g) => [g.userId, g.seat])).toEqual([
      ['x', 99],
      ['y', 100],
    ]);
    expect(res.unseated).toBe(1);
    expect(res.left).toBe(0);
    expect((await baronOffers(db, true)).founderSeatsLeft).toBe(0);
  });

  it('is admin-only, labels each seat and honours dryRun', async () => {
    addUser('paid');
    stripe('paid', 'active', T(5));
    expect(baronHandlers['admin.backfillFounderSeats'].auth).toBe('admin');
    const dry = (await baronHandlers['admin.backfillFounderSeats'].handler(ctx(admin), { dryRun: true })) as {
      dryRun: boolean;
      given: { label: string; seat: number }[];
    };
    expect(dry).toMatchObject({ dryRun: true, given: [{ seat: 1, label: 'paid-li', source: 'stripe' }] });
    expect(seats()).toEqual([]);
    await baronHandlers['admin.backfillFounderSeats'].handler(ctx(admin), {});
    expect(seats()).toMatchObject([{ user_id: 'paid', seat: 1, source: 'stripe', livemode: 1 }]);
  });
});
