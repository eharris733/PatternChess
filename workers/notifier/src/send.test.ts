import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { inHoldoutGroup } from './holdout';
import type { OutboxData } from './outbox';
import { sendRow, type SendableRow, type SendEnv } from './send';

// The send path against the real schema: log first, tracked links, mark sent.

const DATA: OutboxData = {
  firstName: 'Ada',
  streak: 3,
  streakFreezes: 0,
  lastDrillLocalDate: '2026-11-30',
  localToday: '2026-12-01',
  localDow: 2,
  locale: 'en',
  variantSeed: 'x|2026-12-01',
  dueNow: 5,
  liveTotal: 20,
  positionsGoal: 10,
  gamesGoal: 1,
  freshBlunders: 0,
  communityElo: 100,
};
const NOW = new Date('2026-12-01T23:00:00.000Z');

let db: TestD1;
let sent: Array<Record<string, unknown>>;
let fail: boolean;

function addUser(id: string) {
  const t = '2026-11-01T00:00:00.000Z';
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(id, id, `${id}@x.io`, t, t);
  db.sqlite.prepare('INSERT INTO profiles (id, email_unsub_token, referral_code) VALUES (?, ?, ?)').run(id, `${id.slice(0, 8)}-0000-4000-8000-000000000000`, id.slice(0, 8));
}

function env(over: Partial<SendEnv> = {}): SendEnv {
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
    HOLDOUT_PCT: '0',
    ...over,
  };
}

const row = (user_id: string, over: Partial<SendableRow> = {}): SendableRow => ({
  user_id,
  kind: 'daily_plan',
  to_email: `${user_id}@x.io`,
  unsub_token: 'tok',
  dedupe_key: null,
  meta: null,
  data: DATA,
  ...over,
});

const sends = () => db.sqlite.prepare('SELECT id, kind, status, holdout, provider_id, variant, dedupe_key, meta FROM email_sends ORDER BY id').all();

const U1 = '11111111-1111-4111-8111-111111111111';
const HELD = Array.from({ length: 2000 }, (_, i) => `${i.toString(16).padStart(8, '0')}-2222-4222-8222-222222222222`).find((id) =>
  inHoldoutGroup(id, 5),
)!;

beforeEach(async () => {
  db = await openTestD1();
  sent = [];
  fail = false;
  addUser(U1);
  addUser(HELD);
});
afterEach(() => db.close());

describe('sendRow', () => {
  it('logs first, sends with tracked links and marks the row sent with its variant', async () => {
    const out = await sendRow(env(), row(U1), { now: NOW });
    expect(out).toMatchObject({ status: 'sent', sendId: 1, messageId: 'm1' });
    const [log] = sends() as Array<Record<string, unknown>>;
    expect(log).toMatchObject({ id: 1, kind: 'daily_plan', status: 'sent', holdout: 0, provider_id: 'm1' });
    expect(log.variant).toMatch(/^daily_plan:s\d\.p\d\.o\d\.c\d$/);
    expect(sent[0].html).toContain('https://email.patternchess.com/r/1/train?to=');
    expect(sent[0].text).toContain('https://email.patternchess.com/r/1/train?to=');
    expect(sent[0].headers).toEqual({
      'List-Unsubscribe': '<https://email.patternchess.com/unsubscribe?t=tok>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(sent[0]).not.toHaveProperty('replyTo');
  });

  it('adds Reply-To when REPLY_TO is set', async () => {
    await sendRow(env({ REPLY_TO: 'elliot@example.com' }), row(U1), { now: NOW });
    expect(sent[0].replyTo).toBe('elliot@example.com');
  });

  it('removes the pending row when delivery fails, so the next run retries', async () => {
    fail = true;
    await expect(sendRow(env(), row(U1), { now: NOW })).rejects.toThrow(/quota/);
    expect(sends()).toEqual([]);
  });

  it('keeps the row pending (never drops it) when the email went out but marking it sent fails', async () => {
    // A DB whose "mark sent" UPDATE fails; everything else goes to the real one.
    const flaky = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'prepare') {
          return (sql: string) => {
            if (/^UPDATE email_sends SET status = 'sent'/.test(sql)) throw new Error('D1 hiccup');
            return target.prepare(sql);
          };
        }
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = row(U1, { kind: 'welcome', dedupe_key: 'welcome' });
    const out = await sendRow(env({ DB: flaky }), r, { now: NOW });
    expect(out).toMatchObject({ status: 'sent', sendId: 1, messageId: 'm1' });
    expect(sent).toHaveLength(1);
    expect(sends()).toMatchObject([{ id: 1, kind: 'welcome', status: 'pending', dedupe_key: 'welcome' }]);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
    // The pending row still holds the key: the next run cannot send it again.
    expect(await sendRow(env(), r, { now: NOW })).toEqual({ status: 'duplicate' });
    expect(sent).toHaveLength(1);
  });

  it('a duplicate confirm mints no token', async () => {
    db.sqlite.prepare("UPDATE profiles SET contact_email = 'w@x.io' WHERE id = ?").run(U1);
    const r = row(U1, { kind: 'confirm', to_email: 'w@x.io', dedupe_key: 'confirm:2026-12-01' });
    expect((await sendRow(env(), r, { now: NOW, noHoldout: true })).status).toBe('sent');
    expect(await sendRow(env(), r, { now: NOW, noHoldout: true })).toEqual({ status: 'duplicate' });
    expect(db.sqlite.prepare('SELECT count(*) AS n FROM email_confirmations').get()).toEqual({ n: 1 });
  });

  it('sends a dedupe key once', async () => {
    const r = row(U1, { kind: 'milestone', dedupe_key: 'milestone:streak-30', meta: { milestone: 'streak-30' } });
    expect((await sendRow(env(), r, { now: NOW })).status).toBe('sent');
    expect(await sendRow(env(), r, { now: NOW })).toEqual({ status: 'duplicate' });
    expect(sent).toHaveLength(1);
    expect(sends()).toMatchObject([{ dedupe_key: 'milestone:streak-30', meta: '{"milestone":"streak-30"}' }]);
  });

  it('holds back reminder kinds for the holdout group: logged, not sent', async () => {
    const e = env({ HOLDOUT_PCT: '5' });
    expect(await sendRow(e, row(HELD), { now: NOW })).toMatchObject({ status: 'held' });
    expect(sent).toHaveLength(0);
    expect(sends()).toMatchObject([{ kind: 'daily_plan', holdout: 1, status: 'sent', provider_id: null }]);
    expect((sends()[0] as { variant: string }).variant).toMatch(/^daily_plan:/);
    // Non-reminder kinds still go out to them.
    expect((await sendRow(e, row(HELD, { kind: 'weekly_report' }), { now: NOW })).status).toBe('sent');
    // And U1 (not in the group) gets reminders.
    expect(inHoldoutGroup(U1, 5)).toBe(false);
    expect((await sendRow(e, row(U1), { now: NOW })).status).toBe('sent');
    // HOLDOUT_PCT=0 turns it off.
    expect((await sendRow(env({ HOLDOUT_PCT: '0' }), row(HELD), { now: NOW })).status).toBe('sent');
  });

  it('dry runs render and write nothing', async () => {
    const out = await sendRow(env({ HOLDOUT_PCT: '5' }), row(HELD), { now: NOW, dryRun: true });
    expect(out).toMatchObject({ status: 'would-send', holdout: true });
    expect(sends()).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('confirm mints a token and links the confirm page', async () => {
    db.sqlite.prepare("UPDATE profiles SET contact_email = 'w@x.io' WHERE id = ?").run(U1);
    await sendRow(env(), row(U1, { kind: 'confirm', to_email: 'w@x.io' }), { now: NOW, noHoldout: true });
    const token = (db.sqlite.prepare('SELECT token FROM email_confirmations').get() as { token: string }).token;
    expect(sent[0].html).toContain(`https://email.patternchess.com/confirm?c=${token}`);
  });
});
