import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import { openTestD1, type TestD1 } from './rpc/testD1';
import {
  checkoutPriceId,
  effectiveBand,
  linkCustomer,
  pricingCountry,
  supporterBy,
  supporterPriceIds,
  bandOfPrice,
  syncSubscription,
  type StripeEnv,
} from './supporters';

// syncSubscription / linkCustomer against the real D1 schema (node:sqlite shim).

let db: TestD1;
let env: StripeEnv;

function seedUser(id: string) {
  const now = new Date().toISOString();
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, `${id}@example.com`, now, now);
}

function seedSupporter(row: Record<string, unknown>) {
  const r = { user_id: 'u1', stripe_customer_id: 'cus_1', stripe_subscription_id: null, status: 'none', first_supported_at: null, ...row };
  db.sqlite
    .prepare('INSERT INTO supporters (user_id, stripe_customer_id, stripe_subscription_id, status, first_supported_at) VALUES (?, ?, ?, ?, ?)')
    .run(r.user_id, r.stripe_customer_id, r.stripe_subscription_id, r.status, r.first_supported_at);
}

function rowOf(userId = 'u1') {
  return supporterBy(env, 'user_id', userId);
}

function sub(over: Partial<{ id: string; status: string; price: string; cancel: boolean; customer: string }> = {}) {
  return {
    id: over.id ?? 'sub_1',
    status: over.status ?? 'active',
    customer: over.customer ?? 'cus_1',
    cancel_at_period_end: over.cancel ?? false,
    items: { data: [{ price: { id: over.price ?? 'price_pc' }, current_period_end: 1_800_000_000 }] },
  } as unknown as Stripe.Subscription;
}

function stripeWith(s: Stripe.Subscription) {
  return { subscriptions: { retrieve: vi.fn().mockResolvedValue(s) } } as unknown as Stripe;
}

beforeEach(async () => {
  db = await openTestD1();
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  env = { DB: db, STRIPE_SECRET_KEY: 'rk_test', STRIPE_WEBHOOK_SECRET: 'whsec', STRIPE_PRICE_ID: 'price_pc', STRIPE_PORTAL_CONFIG_ID: 'bpc' };
  seedUser('u1');
});

afterEach(() => db.close());

describe('linkCustomer', () => {
  it('creates the row with status none', async () => {
    const row = await linkCustomer(env, 'u1', 'cus_1');
    expect(row).toMatchObject({ user_id: 'u1', stripe_customer_id: 'cus_1', status: 'none', cancel_at_period_end: false });
  });

  it('keeps the first link', async () => {
    await linkCustomer(env, 'u1', 'cus_1');
    const row = await linkCustomer(env, 'u1', 'cus_2');
    expect(row.stripe_customer_id).toBe('cus_1');
  });
});

describe('syncSubscription', () => {
  it('marks a new active subscription and stamps first_supported_at', async () => {
    seedSupporter({});
    expect(await syncSubscription(env, stripeWith(sub()), 'sub_1')).toBe('synced sub_1: active');
    const row = await rowOf();
    expect(row).toMatchObject({ status: 'active', stripe_subscription_id: 'sub_1', cancel_at_period_end: false });
    expect(row!.first_supported_at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(row!.current_period_end).toBe(new Date(1_800_000_000 * 1000).toISOString());
  });

  it('keeps the original first_supported_at', async () => {
    seedSupporter({ status: 'active', stripe_subscription_id: 'sub_1', first_supported_at: '2026-01-01T00:00:00.000Z' });
    await syncSubscription(env, stripeWith(sub({ cancel: true })), 'sub_1');
    const row = await rowOf();
    expect(row).toMatchObject({ cancel_at_period_end: true, first_supported_at: '2026-01-01T00:00:00.000Z' });
  });

  it('records a cancellation', async () => {
    seedSupporter({ status: 'active', stripe_subscription_id: 'sub_1', first_supported_at: '2026-01-01T00:00:00.000Z' });
    await syncSubscription(env, stripeWith(sub({ status: 'canceled' })), 'sub_1');
    expect((await rowOf())!.status).toBe('canceled');
  });

  it('ignores subscriptions to other products on the same Stripe account', async () => {
    seedSupporter({});
    expect(await syncSubscription(env, stripeWith(sub({ price: 'price_findlocal' })), 'sub_1')).toMatch(/ignored/);
    expect((await rowOf())!.status).toBe('none');
  });

  it('accepts the annual, monthly and original prices alike', async () => {
    env = { ...env, STRIPE_PRICE_ID_ANNUAL: 'price_year', STRIPE_PRICE_ID_MONTHLY: 'price_month' };
    for (const price of ['price_year', 'price_month', 'price_pc']) {
      seedSupporter({});
      expect(await syncSubscription(env, stripeWith(sub({ price })), 'sub_1')).toBe('synced sub_1: active');
      db.sqlite.exec('DELETE FROM supporters');
    }
  });

  it('ignores customers with no player', async () => {
    seedSupporter({});
    expect(await syncSubscription(env, stripeWith(sub({ customer: 'cus_other' })), 'sub_1')).toMatch(/no player/);
    expect((await rowOf())!.status).toBe('none');
  });

  it('never lets an old subscription end a newer active one', async () => {
    seedSupporter({ status: 'active', stripe_subscription_id: 'sub_new' });
    expect(await syncSubscription(env, stripeWith(sub({ id: 'sub_old', status: 'canceled' })), 'sub_old')).toMatch(/superseded/);
    expect(await rowOf()).toMatchObject({ status: 'active', stripe_subscription_id: 'sub_new' });
  });
});

describe('price bands', () => {
  const priced = {
    STRIPE_PRICE_ID: 'price_legacy',
    STRIPE_PRICE_ID_ANNUAL: 'price_a_y',
    STRIPE_PRICE_ID_MONTHLY: 'price_a_m',
    STRIPE_PRICE_ID_ANNUAL_B: 'price_b_y',
    STRIPE_PRICE_ID_MONTHLY_B: 'price_b_m',
    STRIPE_PRICE_ID_ANNUAL_C: 'price_c_y',
    STRIPE_PRICE_ID_MONTHLY_C: 'price_c_m',
    STRIPE_PRICE_ID_ANNUAL_D: 'price_d_y',
    STRIPE_PRICE_ID_MONTHLY_D: 'price_d_m',
  };

  it('knows every configured price, so the webhook accepts band subscriptions', () => {
    expect([...supporterPriceIds(priced)].sort()).toEqual(
      ['price_a_m', 'price_a_y', 'price_b_m', 'price_b_y', 'price_c_m', 'price_c_y', 'price_d_m', 'price_d_y', 'price_legacy'].sort(),
    );
    expect([...supporterPriceIds({ STRIPE_PRICE_ID: 'price_legacy' })]).toEqual(['price_legacy']);
  });

  it('charges the band price, or band A when a band is not fully configured', () => {
    expect(checkoutPriceId(priced, 'monthly', 'C')).toBe('price_c_m');
    expect(checkoutPriceId(priced, 'annual', 'B')).toBe('price_b_y');
    expect(checkoutPriceId(priced, 'annual', 'D')).toBe('price_d_y');
    expect(bandOfPrice(priced, 'price_d_m')).toBe('D');
    expect(checkoutPriceId(priced, 'monthly')).toBe('price_a_m');
    const half = { ...priced, STRIPE_PRICE_ID_ANNUAL_C: undefined };
    expect(effectiveBand(half, 'C')).toBe('A');
    expect(checkoutPriceId(half, 'monthly', 'C')).toBe('price_a_m');
  });

  it('reads the country from Cloudflare, with an override only on test keys', () => {
    const req = (country?: string) => Object.assign(new Request('https://x.test/'), { cf: country ? { country } : undefined });
    expect(pricingCountry(req('in'), { STRIPE_SECRET_KEY: 'rk_live_x' })).toBe('IN');
    expect(pricingCountry(req(), { STRIPE_SECRET_KEY: 'rk_live_x' })).toBeNull();
    expect(pricingCountry(req('US'), { STRIPE_SECRET_KEY: 'rk_live_x' }, 'IN')).toBe('US');
    expect(pricingCountry(req('US'), { STRIPE_SECRET_KEY: 'sk_test_x' }, 'in')).toBe('IN');
    expect(pricingCountry(req('US'), { STRIPE_SECRET_KEY: 'sk_test_x' }, 'India')).toBe('US');
  });
});
