import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { buildLinks } from './outbox';
import {
  pendingThanks,
  renderSupporterThanks,
  sendSupporterThanks,
  sweepSupporterThanks,
  type ThanksEnv,
} from './supporterThanks';

// The Supporter thank-you against the real D1 schema: who is owed one, the
// once-only claim, and what the email says.

const NOW = new Date('2026-12-04T15:00:00.000Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';

let db: TestD1;
let sent: Array<Record<string, unknown>>;
let fail: boolean;

function addUser(id: string, over: { email?: string; name?: string; locale?: string; unsubscribed?: boolean } = {}) {
  const t = '2026-11-01T00:00:00.000Z';
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, over.email ?? `${id.slice(0, 4)}@x.io`, t, t);
  db.sqlite
    .prepare(
      'INSERT INTO profiles (id, email_unsub_token, referral_code, display_name, locale, email_unsubscribed_at, email_opt_in) VALUES (?, ?, ?, ?, ?, ?, 0)',
    )
    .run(id, `${id.slice(0, 8)}-0000-4000-8000-000000000000`, id.slice(0, 8), over.name ?? 'Ada Lovelace', over.locale ?? null, over.unsubscribed ? t : null);
}

function stripeSupporter(id: string, status: string, since: string | null) {
  db.sqlite
    .prepare('INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at) VALUES (?, ?, ?, ?)')
    .run(id, `cus_${id.slice(0, 4)}`, status, since);
}

function appleSupporter(id: string, createdAt: string, expiresAt: string, revoked: string | null = null) {
  db.sqlite
    .prepare(
      `INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, environment, last_transaction_id, expires_at, revoked_at, status, created_at, updated_at)
       VALUES (?, ?, 'patternchess_supporter_annual', 'Production', 't1', ?, ?, 'active', ?, ?)`,
    )
    .run(`otx_${id.slice(0, 4)}`, id, expiresAt, revoked, createdAt, createdAt);
}

function env(over: Partial<ThanksEnv> = {}): ThanksEnv {
  return {
    DB: db,
    EMAIL: {
      send: vi.fn(async (m: Record<string, unknown>) => {
        if (fail) throw new Error('quota');
        sent.push(m);
        return { messageId: `m${sent.length}` };
      }),
    } as unknown as SendEmail,
    APP_URL: 'https://patternchess.com',
    EMAIL_URL: 'https://email.patternchess.com',
    ADMIN_SECRET: 'admin',
    REPLY_TO: 'elliot@patternchess.com',
    SEND_MODE: 'live',
    TEST_RECIPIENTS: '',
    ...over,
  };
}

const thanksRows = () => db.sqlite.prepare('SELECT user_id, source, to_email, provider_id FROM supporter_thanks ORDER BY user_id').all();

beforeEach(async () => {
  db = await openTestD1();
  sent = [];
  fail = false;
});

describe('sendSupporterThanks', () => {
  it('thanks a new Stripe supporter once, with Reply-To, whatever their reminder settings', async () => {
    addUser(U1);
    stripeSupporter(U1, 'active', ago(0.01));

    const out = await sendSupporterThanks(env(), U1, { now: NOW });
    expect(out).toMatchObject({ sent: true, source: 'stripe', to: `${U1.slice(0, 4)}@x.io` });
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('Welcome, Baron. Thank you for backing PatternChess');
    expect(sent[0].replyTo).toBe('elliot@patternchess.com');
    expect(sent[0].text).toContain('Hi Ada,');
    expect(sent[0].text).toContain('just reply to this email. We read everything');
    expect(sent[0].text).toMatch(/\/profile\?[^ ]*#supporter/);
    expect(sent[0].text).toContain("You're getting this because you became a PatternChess Baron.");
    expect(thanksRows()).toEqual([{ user_id: U1, source: 'stripe', to_email: `${U1.slice(0, 4)}@x.io`, provider_id: 'm1' }]);

    // Every later trigger (webhook retries, the sweep) is a no-op.
    expect(await sendSupporterThanks(env(), U1, { now: NOW })).toEqual({ sent: false, reason: 'already_thanked' });
    expect(sent).toHaveLength(1);
  });

  it('skips supporters from before the window unless forced, and lapsed ones', async () => {
    addUser(U1);
    stripeSupporter(U1, 'active', ago(30));
    addUser(U2);
    stripeSupporter(U2, 'canceled', ago(1));

    expect(await sendSupporterThanks(env(), U1, { now: NOW })).toEqual({ sent: false, reason: 'not_a_new_supporter' });
    expect(await sendSupporterThanks(env(), U2, { now: NOW })).toEqual({ sent: false, reason: 'not_a_new_supporter' });
    expect(await sendSupporterThanks(env(), U1, { now: NOW, force: true })).toMatchObject({ sent: true });
    expect(sent).toHaveLength(1);
  });

  it('thanks an App Store supporter without the web billing link', async () => {
    addUser(U1);
    appleSupporter(U1, ago(0.1), ago(-365));

    expect(await sendSupporterThanks(env(), U1, { now: NOW })).toMatchObject({ sent: true, source: 'apple' });
    expect(sent[0].text).toContain('App Store settings');
    expect(sent[0].text).not.toContain('/profile');
  });

  it('never mails one-click unsubscribers or players with no address', async () => {
    addUser(U1, { unsubscribed: true });
    stripeSupporter(U1, 'active', ago(0));
    addUser(U2, { email: 'ada@lichess.invalid' });
    stripeSupporter(U2, 'active', ago(0));

    expect(await sendSupporterThanks(env(), U1, { now: NOW })).toEqual({ sent: false, reason: 'unsubscribed' });
    expect(await sendSupporterThanks(env(), U2, { now: NOW })).toEqual({ sent: false, reason: 'no_address' });
    expect(sent).toHaveLength(0);
  });

  it('holds back in test mode without claiming, so it goes out once live', async () => {
    addUser(U1);
    stripeSupporter(U1, 'active', ago(0));

    expect(await sendSupporterThanks(env({ SEND_MODE: 'test' }), U1, { now: NOW })).toEqual({ sent: false, reason: 'test_mode' });
    expect(thanksRows()).toEqual([]);
    expect(await sendSupporterThanks(env(), U1, { now: NOW })).toMatchObject({ sent: true });
  });

  it('releases the claim when delivery fails', async () => {
    addUser(U1);
    stripeSupporter(U1, 'active', ago(0));
    fail = true;

    await expect(sendSupporterThanks(env(), U1, { now: NOW })).rejects.toThrow('quota');
    expect(thanksRows()).toEqual([]);
    fail = false;
    expect(await sendSupporterThanks(env(), U1, { now: NOW })).toMatchObject({ sent: true });
  });

  it('writes in the player’s language', async () => {
    addUser(U1, { locale: 'es' });
    stripeSupporter(U1, 'trialing', ago(0));

    await sendSupporterThanks(env(), U1, { now: NOW });
    expect(sent[0].subject).toBe('Bienvenido, Barón. Gracias por apoyar PatternChess');
    expect(sent[0].text).toContain('Leemos todo');
  });
});

describe('sweep', () => {
  it('finds only new supporters not yet thanked, from either store', async () => {
    addUser(U1);
    stripeSupporter(U1, 'active', ago(1));
    addUser(U2);
    appleSupporter(U2, ago(2), ago(-30));
    addUser(U3);
    stripeSupporter(U3, 'active', ago(60));

    expect(await pendingThanks(db, NOW)).toEqual([U1, U2]);
    const summary = await sweepSupporterThanks(env(), NOW);
    expect(summary).toEqual({ sent: 2, skipped: [], failed: [] });
    expect(await pendingThanks(db, NOW)).toEqual([]);
  });

  it('ignores revoked or expired App Store subscriptions', async () => {
    addUser(U1);
    appleSupporter(U1, ago(1), ago(-30), ago(0.5));
    addUser(U2);
    appleSupporter(U2, ago(1), ago(0.5));
    expect(await pendingThanks(db, NOW)).toEqual([]);
  });
});

describe('renderSupporterThanks', () => {
  it('has no emoji and never pitches anything', () => {
    const links = buildLinks({ app: 'https://patternchess.com', email: 'https://email.patternchess.com' }, 'supporter_thanks', 'tok');
    for (const locale of ['en', 'es', 'pt'] as const) {
      for (const source of ['stripe', 'apple'] as const) {
        const email = renderSupporterThanks({ firstName: null, locale, source }, links);
        expect(email.text).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(email.html).not.toMatch(/\$\d|checkout|upgrade/i);
      }
    }
  });
});
