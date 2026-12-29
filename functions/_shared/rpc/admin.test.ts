import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../auth';
import {
  __test,
  computeOutreach,
  computeRetention,
  emailSendStats,
  filterUserList,
  localDay,
  handlers,
  LICHESS_DM_DAILY_CAP,
  lichessHandleFromLeadKey,
  mondayOf,
  percentileCont,
  type FunnelUser,
} from './admin';
import { openTestD1, type TestD1 } from './testD1';

describe('pure helpers', () => {
  it('percentileCont interpolates like Postgres', () => {
    expect(percentileCont([], 0.5)).toBe(0);
    expect(percentileCont([5], 0.5)).toBe(5);
    expect(percentileCont([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentileCont([9, 1, 5], 0.5)).toBe(5);
  });
  it('mondayOf', () => {
    expect(mondayOf('2026-11-22')).toBe('2026-11-16');
    expect(mondayOf('2026-11-16')).toBe('2026-11-16');
    expect(mondayOf('2026-11-01')).toBe('2026-10-26');
  });
});

describe('computeRetention', () => {
  it('counts activity on the exact day (or inside the window), only once the window has passed', () => {
    const today = '2026-11-22';
    const r = computeRetention({
      today,
      users: [
        { id: 'a', signup: '2026-10-01', today },
        { id: 'b', signup: '2026-10-20', today },
        { id: 'c', signup: '2026-11-21', today },
      ],
      active: [
        { user_id: 'a', d: '2026-10-01' },
        { user_id: 'a', d: '2026-10-02' }, // a: day 1
        { user_id: 'a', d: '2026-10-09' }, // a: day 8
        { user_id: 'b', d: '2026-10-20' },
        { user_id: 'b', d: '2026-11-17' }, // b: day 28
        { user_id: 'zz', d: '2026-11-17' }, // no profile: ignored in weeks
      ],
    });
    expect(r.byMonth.map((c) => c.cohort)).toEqual(['2026-11', '2026-10']);
    expect(r.byWeek.map((c) => c.cohort)).toEqual(['2026-11-16', '2026-10-19', '2026-09-28']);
    const all = r.all;
    expect(all).toMatchObject({ cohort: 'all', signups: 3, trained: 2, trained2Days: 2, trained5Days: 0 });
    // D1: a and b have finished day 1; c signed up yesterday, so today is still day 1 → not eligible.
    expect(all.windows.d1).toEqual({ eligible: 2, retained: 1 });
    // D7 is the exact day: a came back on day 8, b on day 28 → neither.
    expect(all.windows.d7).toEqual({ eligible: 2, retained: 0 });
    // Week 2 (days 8–14): a (day 8).
    expect(all.windows.w2).toEqual({ eligible: 2, retained: 1 });
    // Week 4 (days 22–28): b (day 28); b signed up 33 days ago so the window is over.
    expect(all.windows.w4).toEqual({ eligible: 2, retained: 1 });
    // D30: b is on day 33, so eligible, but a later return doesn't count for D30.
    expect(all.windows.d30).toEqual({ eligible: 2, retained: 0 });
    expect(all.windows.w8).toEqual({ eligible: 0, retained: 0 });
    expect(r.weeks).toEqual([
      { week: '2026-09-28', active: 1, returning: 0 },
      { week: '2026-10-05', active: 1, returning: 1 },
      { week: '2026-10-19', active: 1, returning: 0 },
      { week: '2026-11-16', active: 1, returning: 1 },
    ]);
  });

  it("uses each user's own today for eligibility", () => {
    // Still Nov 21 in the user's zone: day 1 (Nov 21) hasn't ended yet.
    const r = computeRetention({
      today: '2026-11-22',
      users: [{ id: 'a', signup: '2026-11-20', today: '2026-11-21' }],
      active: [{ user_id: 'a', d: '2026-11-21' }],
    });
    expect(r.all.windows.d1).toEqual({ eligible: 0, retained: 0 });
  });
});

describe('localDay', () => {
  it('converts to the zone, falling back to UTC', () => {
    expect(localDay('2026-11-22T03:00:00.000Z', 'America/New_York')).toBe('2026-11-21');
    expect(localDay('2026-11-22T03:00:00.000Z', null)).toBe('2026-11-22');
    expect(localDay('2026-11-22T03:00:00.000Z', 'Not/AZone')).toBe('2026-11-22');
  });
});

const fu = (p: Partial<FunnelUser> & { id: string }): FunnelUser => ({
  email: null,
  displayName: null,
  lichessUsername: null,
  chesscomUsername: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  connected: false,
  synced: false,
  foundBlunders: false,
  openedTraining: false,
  trained: false,
  games: 0,
  blunders: 0,
  trainingSessions: 0,
  lastSessionAt: null,
  lastActive: null,
  ...p,
});

describe('filterUserList', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');
  const users = [
    fu({ id: 'a', trained: true, trainingSessions: 3, lastSessionAt: '2026-11-01T00:00:00.000Z', createdAt: '2026-03-01T00:00:00.000Z' }),
    fu({ id: 'b', trained: true, trainingSessions: 9, lastActive: '2026-11-22T06:00:00.000Z' }),
    fu({ id: 'c', synced: true, lastActive: '2026-11-20T00:00:00.000Z', createdAt: '2026-05-01T00:00:00.000Z' }),
    fu({ id: 'd', createdAt: '2026-06-01T00:00:00.000Z' }),
  ];
  it('orders trained by sessions, activity tiles by last activity, else newest', () => {
    expect(filterUserList(users, 'trained', now).map((u) => u.id)).toEqual(['b', 'a']);
    expect(filterUserList(users, 'dau', now).map((u) => u.id)).toEqual(['b']);
    expect(filterUserList(users, 'wau', now).map((u) => u.id)).toEqual(['b', 'c']);
    expect(filterUserList(users, 'signups', now).map((u) => u.id)).toEqual(['d', 'c', 'a', 'b']);
  });
});

describe('computeOutreach', () => {
  const input = {
    profiles: [
      { id: 'p1', created_at: '2026-11-01T00:00:00.000Z', anon_id: 'anon1', lichess_username: 'Alice', chesscom_username: null, email: 'a@x.com', has_games: false, trained: false, blunders: 0 },
      { id: 'p2', created_at: '2026-11-02T00:00:00.000Z', anon_id: null, lichess_username: null, chesscom_username: null, email: 'b@x.com', has_games: false, trained: false, blunders: 0 },
      { id: 'p3', created_at: '2026-11-03T00:00:00.000Z', anon_id: null, lichess_username: null, chesscom_username: 'Carl', email: null, has_games: true, trained: false, blunders: 4 },
      { id: 'p4', created_at: '2026-11-04T00:00:00.000Z', anon_id: null, lichess_username: 'dan', chesscom_username: null, email: null, has_games: true, trained: true, blunders: 9 },
    ],
    demoEvents: [
      { anon_id: 'x1', platform: 'lichess', username: 'Zed', created_at: '2026-11-05T00:00:00.000Z' },
      { anon_id: 'x2', platform: 'lichess', username: 'zed', created_at: '2026-11-06T00:00:00.000Z' },
      { anon_id: 'anon1', platform: 'lichess', username: 'other', created_at: '2026-11-07T00:00:00.000Z' }, // converted
      { anon_id: 'x3', platform: 'lichess', username: 'ALICE', created_at: '2026-11-08T00:00:00.000Z' }, // signed up handle
      { anon_id: 'x4', platform: 'chesscom', username: 'yan', created_at: '2026-11-09T00:00:00.000Z' },
    ],
    outreach: [
      { lead_key: 'chesscom:yan', segment: 'demo_only', contacted_at: '2026-11-10T00:00:00.000Z', note: 'hi' },
      { lead_key: 'user:p2', segment: 'signed_up_not_connected', contacted_at: '2026-11-11T00:00:00.000Z', note: null },
    ],
    sessionStarts: new Map([['p2', ['2026-11-12T00:00:00.000Z']]]),
  };
  it('segments leads and counts the uncontacted ones', () => {
    const r = computeOutreach('demo_only', input);
    expect(r.counts).toEqual({
      demo_only: 1, // zed (yan is contacted)
      signed_up_not_connected: 0,
      connected_no_games: 1,
      synced_never_trained: 1,
      contacted: 2,
    });
    expect(r.rows.map((x) => [x.leadKey, x.username, x.attempts, x.contactedAt !== null])).toEqual([
      ['lichess:zed', 'zed', 2, false],
      ['chesscom:yan', 'yan', 1, true],
    ]);
    expect(r.rows[0]).toMatchObject({ since: '2026-11-05T00:00:00.000Z', lastSeen: '2026-11-06T00:00:00.000Z', signedUp: false });
  });
  it('carries the fact for accounts and the variant each send used', () => {
    const fact = { kind: 'motif' as const, motif: 'missedFork' as const, count: 5, whileWinning: 1 };
    const withFact = {
      ...input,
      profiles: input.profiles.map((p) => (p.id === 'p3' ? { ...p, fact } : p)),
      outreach: [{ ...input.outreach[0], variant: 'demo_only/plain/a' }, input.outreach[1]],
    };
    expect(computeOutreach('synced_never_trained', withFact).rows[0]).toMatchObject({ leadKey: 'chesscom:carl', fact });
    expect(computeOutreach('contacted', withFact).rows.find((r) => r.leadKey === 'chesscom:yan')?.variant).toBe(
      'demo_only/plain/a',
    );
  });
  it('lists contacted leads with sign-up and training since contact', () => {
    const r = computeOutreach('contacted', input);
    expect(r.rows).toEqual([
      { leadKey: 'user:p2', platform: 'user', username: null, email: 'b@x.com', since: null, lastSeen: null, attempts: null, blunders: 0, fact: null, contactedAt: '2026-11-11T00:00:00.000Z', note: null, variant: null, signedUp: true, trainedSinceContact: true, unreachableAt: null, unreachableReason: null },
      { leadKey: 'chesscom:yan', platform: 'chesscom', username: 'yan', email: null, since: null, lastSeen: null, attempts: null, blunders: null, fact: null, contactedAt: '2026-11-10T00:00:00.000Z', note: 'hi', variant: null, signedUp: false, trainedSinceContact: false, unreachableAt: null, unreachableReason: null },
    ]);
  });
  it("leaves can't-message leads out of the counts and lists them last", () => {
    const r = computeOutreach('demo_only', {
      ...input,
      demoEvents: [
        ...input.demoEvents,
        { anon_id: 'x5', platform: 'lichess', username: 'mike', created_at: '2026-11-20T00:00:00.000Z' },
      ],
      unreachable: [{ lead_key: 'lichess:mike', reason: 'lichess_closed', marked_at: '2026-12-02T00:00:00.000Z' }],
    });
    expect(r.counts.demo_only).toBe(1); // zed only: yan is contacted, mike can't be messaged
    expect(r.rows.map((x) => [x.leadKey, x.unreachableReason])).toEqual([
      ['lichess:zed', null],
      ['chesscom:yan', null],
      ['lichess:mike', 'lichess_closed'],
    ]);
    expect(r.rows[2].unreachableAt).toBe('2026-12-02T00:00:00.000Z');
  });
});

// --- handlers against the real D1 schema --------------------------------------

let db: TestD1;
const admin: SessionUser = { id: 'admin', email: 'elliotmharris@gmail.com', name: 'E', image: null, provider: 'google' };
const ctx = () => ({ db, env: {}, user: admin, request: new Request('https://x/api/rpc/x'), waitUntil: () => {} });

function addUser(id: string, email: string, p: Record<string, unknown> = {}) {
  db.sqlite
    .prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)`)
    .run(id, id, email, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const row: Record<string, unknown> = { id, created_at: '2026-01-01T00:00:00.000Z', referral_code: id.padEnd(8, 'x'), ...p };
  const cols = Object.keys(row);
  db.sqlite
    .prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c] as string | number | null));
}

beforeEach(async () => {
  db = await openTestD1();
});
afterEach(() => db.close());

describe('admin handlers (SQLite)', () => {
  it('kpis: funnel excludes the owner, emails hide the Lichess placeholder', async () => {
    const recent = new Date(Date.now() - 3600_000).toISOString();
    addUser('admin', 'elliotmharris@gmail.com');
    addUser('u1', 'one@example.com', { chesscom_username: 'one' });
    addUser('u2', 'lich@lichess.invalid', { lichess_username: 'lich' });
    db.sqlite
      .prepare(
        `INSERT INTO training_sessions (id, user_id, started_at, ended_at, local_date, blunders_attempted) VALUES
         ('s1', 'u1', ?, ?, '2026-11-22', 3), ('s2', 'admin', ?, NULL, '2026-11-22', 1)`,
      )
      .run(recent, new Date(Date.parse(recent) + 600_000).toISOString(), recent);
    db.sqlite
      .prepare(
        `INSERT INTO funnel_events (id, anon_id, type, user_agent, created_at) VALUES
         ('e1', 'h1', 'landing_view', 'Mozilla/5.0', '2026-11-20T00:00:00.000Z'),
         ('e2', 'h1', 'landing_view', NULL, '2026-11-21T00:00:00.000Z'),
         ('e3', 'b1', 'landing_view', 'Googlebot/2.1', '2026-11-21T00:00:00.000Z')`,
      )
      .run();
    const k = (await handlers['admin.kpis'].handler(ctx(), {})) as Awaited<ReturnType<typeof __test.adminKpis>>;
    expect(k.totals).toEqual({ signups: 2, connected: 2, synced: 0, foundBlunders: 0, openedTraining: 1, trained: 1 });
    expect(k.activity).toEqual({ dau: 2, wau: 2, mau: 2 });
    expect(k.landingFunnel).toEqual({ views: 1, entered: 0, converted: 0 });
    expect(k.viewsByDay).toEqual([
      { date: '2026-11-20', count: 1 },
      { date: '2026-11-21', count: 1 },
    ]);
    expect(k.trainingAnalytics.medianDurationSeconds).toBe(600);
    expect(k.recentSignups.map((r) => r.email).sort()).toEqual([null, 'one@example.com']);
    expect(k.trainingAnalytics.topTrainees).toHaveLength(2);
  });

  it('userList validates the category', async () => {
    await expect(handlers['admin.userList'].handler(ctx(), { category: 'nope' })).rejects.toMatchObject({ status: 400 });
    addUser('u1', 'one@example.com');
    const rows = (await handlers['admin.userList'].handler(ctx(), { category: 'signups' })) as { email: string }[];
    expect(rows.map((r) => r.email)).toEqual(['one@example.com']);
  });

  it('mark / unmark contacted round-trips and keeps the first note', async () => {
    await handlers['admin.markContacted'].handler(ctx(), { leadKey: 'lichess:zed', segment: 'demo_only', note: 'first' });
    await handlers['admin.markContacted'].handler(ctx(), { leadKey: 'lichess:zed', segment: 'demo_only', note: '' });
    const row = db.sqlite.prepare(`SELECT note FROM lead_outreach WHERE lead_key = 'lichess:zed'`).get() as { note: string };
    expect(row.note).toBe('first');
    const leads = (await handlers['admin.outreachLeads'].handler(ctx(), { segment: 'contacted' })) as { rows: unknown[] };
    expect(leads.rows).toHaveLength(1);
    await handlers['admin.unmarkContacted'].handler(ctx(), { leadKey: 'lichess:zed' });
    expect(db.sqlite.prepare(`SELECT count(*) AS n FROM lead_outreach`).get()).toEqual({ n: 0 });
  });

  it('funnel.track inserts a validated event; landingCtas groups by source', async () => {
    const req = new Request('https://x/api/rpc/funnel.track', { headers: { 'user-agent': 'UA-from-header' } });
    const pctx = { ...ctx(), user: null, request: req };
    await expect(handlers['funnel.track'].handler(pctx, { type: 'evil', anon_id: 'a' })).rejects.toMatchObject({ status: 400 });
    await expect(handlers['funnel.track'].handler(pctx, { type: 'cta_click' })).rejects.toMatchObject({ status: 400 });
    await handlers['funnel.track'].handler(pctx, { type: 'cta_click', anon_id: 'a1', source: 'hero' });
    await handlers['funnel.track'].handler(pctx, { type: 'cta_click', anon_id: 'a1', source: 'hero' });
    await handlers['funnel.track'].handler(pctx, { type: 'lead_return', anon_id: 'a2' });
    const ev = db.sqlite.prepare(`SELECT user_agent FROM funnel_events LIMIT 1`).get() as { user_agent: string };
    expect(ev.user_agent).toBe('UA-from-header');
    const ctas = await handlers['admin.landingCtas'].handler(ctx(), { days: 30 });
    expect(ctas).toEqual([
      { type: 'cta_click', source: 'hero', events: 2, visitors: 1 },
      { type: 'lead_return', source: '(none)', events: 1, visitors: 1 },
    ]);
  });

  it('emailStats and supporters', async () => {
    addUser('u1', 'one@example.com', { email_opt_in: 1, created_at: '2026-01-01T00:00:00.000Z' });
    addUser('u2', 'l@lichess.invalid', { email_opt_in: 1 });
    db.sqlite
      .prepare(
        `INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at, cancel_at_period_end)
         VALUES ('u2', 'cus_1', 'active', '2026-11-01T00:00:00.000Z', 1)`,
      )
      .run();
    const s = (await handlers['admin.emailStats'].handler(ctx(), {})) as Record<string, unknown>;
    expect(s).toMatchObject({ optedIn: 2, reachable: 1, noAddress: 1, unsubscribed30d: 0, kinds: [] });
    const sup = await handlers['admin.supporters'].handler(ctx(), {});
    expect(sup).toEqual([
      {
        user_id: 'u2',
        label: 'Player',
        email: null,
        status: 'active',
        first_supported_at: '2026-11-01T00:00:00.000Z',
        current_period_end: null,
        cancel_at_period_end: true,
        beta_invited_at: null,
      },
    ]);
  });

  it('emailStats: per kind, per variant, clicks and holdout vs treated (email v2)', async () => {
    addUser('u1', 'one@example.com');
    addUser('u2', 'two@example.com');
    const day = 86_400_000;
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();
    const send = db.sqlite.prepare(
      `INSERT INTO email_sends (id, user_id, kind, to_email, sent_at, variant, holdout, status) VALUES (?, ?, ?, 'x', ?, ?, ?, ?)`,
    );
    send.run(1, 'u1', 'daily_plan', at(3), 'daily_plan:s1.p1.o1.c1', 0, 'sent');
    send.run(2, 'u1', 'daily_plan', at(2), 'daily_plan:s2.p1.o1.c1', 0, 'sent');
    send.run(3, 'u2', 'daily_plan', at(2), null, 1, 'sent'); // holdout: logged, not mailed
    send.run(4, 'u2', 'daily_plan', at(1), null, 0, 'pending'); // in flight: not counted
    send.run(5, 'u1', 'weekly_report', at(40), null, 0, 'sent'); // too old
    db.sqlite.prepare(`INSERT INTO email_clicks (send_id, user_id, link) VALUES (1, 'u1', 'train'), (1, 'u1', 'drill')`).run();
    // u1 trained 2 h after send 1; u2 trained 1 h after its held-back send.
    const sess = db.sqlite.prepare(
      `INSERT INTO training_sessions (id, user_id, started_at, local_date, blunders_attempted) VALUES (?, ?, ?, '2026-11-22', 3)`,
    );
    sess.run('t1', 'u1', new Date(Date.parse(at(3)) + 2 * 3600_000).toISOString());
    sess.run('t2', 'u2', new Date(Date.parse(at(2)) + 3600_000).toISOString());

    const s = (await handlers['admin.emailStats'].handler(ctx(), {})) as ReturnType<typeof emailSendStats>;
    expect(s.kinds).toEqual([
      {
        kind: 'daily_plan',
        sent: 2,
        returned: 1,
        clicked: 1,
        clicks: 2,
        clickRate: 0.5,
        people: 1,
        peopleReturned: 1,
        peopleReturnRate: 1,
      },
    ]);
    expect(s.variants).toEqual([
      { kind: 'daily_plan', variant: 'daily_plan:s1.p1.o1.c1', sent: 1, returned: 1, clicked: 1, clickRate: 1, returnRate: 1 },
      { kind: 'daily_plan', variant: 'daily_plan:s2.p1.o1.c1', sent: 1, returned: 0, clicked: 0, clickRate: 0, returnRate: 0 },
    ]);
    expect(s.holdout).toEqual([
      {
        kind: 'daily_plan',
        treated: 2,
        treatedReturned: 1,
        treatedReturnRate: 0.5,
        held: 1,
        heldReturned: 1,
        heldReturnRate: 1,
        treatedPeople: 1,
        treatedPeopleReturned: 1,
        treatedPeopleRate: 1,
        heldPeople: 1,
        heldPeopleReturned: 1,
        heldPeopleRate: 1,
        // One held-back player says nothing: no lift until MIN_HELD_PEOPLE.
        lift: null,
        liftMargin: null,
      },
    ]);
    expect(s.allReminders).toMatchObject({ treatedPeople: 1, heldPeople: 1, lift: null });
  });

  it('emailStats: holdout counts players, not logged sends, and pools every reminder kind', async () => {
    const day = 86_400_000;
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();
    const send = db.sqlite.prepare(
      `INSERT INTO email_sends (id, user_id, kind, to_email, sent_at, holdout, status) VALUES (?, ?, ?, 'x', ?, ?, 'sent')`,
    );
    const sess = db.sqlite.prepare(
      `INSERT INTO training_sessions (id, user_id, started_at, local_date, blunders_attempted) VALUES (?, ?, ?, '2026-12-01', 2)`,
    );
    let id = 1;
    // 40 mailed players (half came back) and 20 held back (a quarter came
    // back), over two reminder kinds; held-back players are logged 5 times each.
    for (let i = 0; i < 40; i++) {
      const uid = `m${i}`;
      addUser(uid, `${uid}@example.com`);
      send.run(id++, uid, i % 2 ? 'streak_at_risk' : 'winback', at(3), 0);
      if (i < 20) sess.run(`ts-${uid}`, uid, new Date(Date.parse(at(3)) + 3600_000).toISOString());
    }
    for (let i = 0; i < 20; i++) {
      const uid = `h${i}`;
      addUser(uid, `${uid}@example.com`);
      for (let d = 1; d <= 5; d++) send.run(id++, uid, i % 2 ? 'streak_at_risk' : 'winback', at(d), 1);
      if (i < 5) sess.run(`ts-${uid}`, uid, new Date(Date.parse(at(3)) + 3600_000).toISOString());
    }
    // A course lesson finished within a day counts as coming back too.
    addUser('lesson', 'lesson@example.com');
    send.run(id++, 'lesson', 'weekly_report', at(2), 0);
    db.sqlite
      .prepare(
        `INSERT INTO course_progress (user_id, course_slug, day, local_date, completed_at) VALUES ('lesson', 'c', 1, '2026-12-01', ?)`,
      )
      .run(new Date(Date.parse(at(2)) + 3600_000).toISOString());
    // Welcome goes out at sign-up: no return rate for it.
    send.run(id++, 'lesson', 'welcome', at(2), 0);

    const s = (await handlers['admin.emailStats'].handler(ctx(), {})) as ReturnType<typeof emailSendStats>;
    const winback = s.holdout.find((h) => h.kind === 'winback')!;
    expect(winback).toMatchObject({ held: 50, heldPeople: 10, heldPeopleReturned: 3, lift: null });
    expect(s.allReminders).toMatchObject({
      treatedPeople: 40,
      treatedPeopleReturned: 20,
      heldPeople: 20,
      heldPeopleReturned: 5,
    });
    expect(s.allReminders!.lift).toBeCloseTo(0.25);
    expect(s.allReminders!.liftMargin).toBeGreaterThan(0.2);
    expect(s.kinds.find((k) => k.kind === 'weekly_report')).toMatchObject({ people: 1, peopleReturnRate: 1 });
    expect(s.kinds.find((k) => k.kind === 'welcome')).toMatchObject({ people: 1, peopleReturnRate: null });
  });

  it('upgrades: paid within 14 days from Stripe and the App Store, checkout from the supporters row', async () => {
    const day = 86_400_000;
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();
    for (const id of ['paid', 'ios', 'looked', 'none']) addUser(id, `${id}@example.com`, { created_at: at(30) });
    db.sqlite
      .prepare(
        `INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at, created_at) VALUES
           ('paid', 'cus_p', 'active', ?, ?), ('looked', 'cus_l', 'none', NULL, ?)`,
      )
      .run(at(29), at(29), at(28));
    db.sqlite
      .prepare(
        `INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, last_transaction_id, expires_at, created_at, updated_at)
         VALUES ('t1', 'ios', 'p', 't1', ?, ?, ?)`,
      )
      .run(at(-20), at(25), at(25));
    const r = (await handlers['admin.upgrades'].handler(ctx(), {})) as {
      rolling: { signups: number; checkout: number; paid: number };
      payingNow: number;
      paidEver: number;
    };
    expect(r.rolling).toEqual(expect.objectContaining({ signups: 4, checkout: 3, paid: 2 }));
    expect(r.payingNow).toBe(2);
    expect(r.paidEver).toBe(2);
  });

  it('emailStats: clicks per link within each kind (holdout, pending and old sends left out)', async () => {
    addUser('u1', 'one@example.com');
    const day = 86_400_000;
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();
    const send = db.sqlite.prepare(
      `INSERT INTO email_sends (id, user_id, kind, to_email, sent_at, holdout, status) VALUES (?, 'u1', ?, 'x', ?, ?, ?)`,
    );
    send.run(1, 'daily_plan', at(3), 0, 'sent');
    send.run(2, 'daily_plan', at(2), 0, 'sent');
    send.run(3, 'weekly_report', at(1), 0, 'sent');
    send.run(4, 'daily_plan', at(1), 0, 'pending');
    send.run(5, 'daily_plan', at(40), 0, 'sent');
    db.sqlite
      .prepare(
        `INSERT INTO email_clicks (send_id, user_id, link) VALUES
           (1, 'u1', 'train'), (1, 'u1', 'train'), (2, 'u1', 'train'), (2, 'u1', 'drill'),
           (3, 'u1', 'report'), (4, 'u1', 'train'), (5, 'u1', 'train')`,
      )
      .run();
    const s = (await handlers['admin.emailStats'].handler(ctx(), {})) as { links: unknown };
    expect(s.links).toEqual([
      { kind: 'daily_plan', link: 'train', clicks: 3, sends: 2 },
      { kind: 'daily_plan', link: 'drill', clicks: 1, sends: 1 },
      { kind: 'weekly_report', link: 'report', clicks: 1, sends: 1 },
    ]);
  });
});

describe('admin.sendLichessMessage', () => {
  const send = handlers['admin.sendLichessMessage'].handler;
  const withToken = () => ({ ...ctx(), env: { LICHESS_MSG_TOKEN: 'lip_test' } }) as unknown as ReturnType<typeof ctx>;
  let calls: { url: string; init: RequestInit }[];

  function stubLichess(status = 200, body = '{"ok":true}') {
    calls = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(body, { status });
    });
  }
  afterEach(() => vi.unstubAllGlobals());

  it('posts the text to the lead\'s inbox with the token, then marks the lead contacted', async () => {
    stubLichess();
    const out = await send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: '  Hi zed!  ' });
    expect(out).toEqual({ sent: true });
    expect(calls).toHaveLength(1);
    // No /api prefix: Lichess serves the inbox endpoint at /inbox/{username}.
    expect(calls[0].url).toBe('https://lichess.org/inbox/zed');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer lip_test');
    expect(new URLSearchParams(calls[0].init.body as string).get('text')).toBe('Hi zed!');
    const row = db.sqlite.prepare(`SELECT segment FROM lead_outreach WHERE lead_key = 'lichess:zed'`).get();
    expect(row).toEqual({ segment: 'demo_only' });
  });

  it('never messages the same lead twice', async () => {
    stubLichess();
    await send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: 'Hi' });
    await expect(send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({
      status: 409,
    });
    expect(calls).toHaveLength(1);
  });

  it('stops at the daily cap', async () => {
    stubLichess();
    const now = new Date().toISOString();
    const ins = db.sqlite.prepare(`INSERT INTO lead_outreach (lead_key, segment, contacted_at) VALUES (?, 'demo_only', ?)`);
    for (let i = 0; i < LICHESS_DM_DAILY_CAP; i++) ins.run(`lichess:p${i}`, now);
    await expect(send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({
      status: 429,
    });
    expect(calls).toHaveLength(0);
  });

  it('rejects non-Lichess leads, empty text and a missing token without calling Lichess', async () => {
    stubLichess();
    await expect(send(withToken(), { leadKey: 'chesscom:zed', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({ status: 400 });
    await expect(send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: '   ' })).rejects.toMatchObject({ status: 400 });
    await expect(send(ctx(), { leadKey: 'lichess:zed', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({ status: 424 });
    expect(calls).toHaveLength(0);
  });

  it('surfaces Lichess\'s refusal and leaves the lead uncontacted', async () => {
    stubLichess(400, '{"error":"You cannot send messages to this player"}');
    await expect(send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({
      status: 424,
      message: expect.stringContaining('You cannot send messages to this player'),
    });
    expect(db.sqlite.prepare(`SELECT count(*) AS n FROM lead_outreach`).get()).toEqual({ n: 0 });
  });

  it('turns an HTML error page into readable text', async () => {
    stubLichess(404, '<html><head><style>p{}</style></head><body><h1>Page not found</h1><p>Sorry.</p></body></html>');
    await expect(send(withToken(), { leadKey: 'lichess:zed', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({
      status: 424,
      message: 'Lichess refused the message (404): Page not found Sorry.',
    });
  });

  it("marks the lead can't-message when Lichess rejects it, then never retries", async () => {
    stubLichess(400, '{"error":"The message was rejected"}');
    await expect(send(withToken(), { leadKey: 'lichess:mike', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({
      status: 424,
      code: 'lichess_closed',
      message: "mike doesn't accept new messages on Lichess. Marked can't message.",
    });
    expect(db.sqlite.prepare(`SELECT reason FROM lead_unreachable WHERE lead_key = 'lichess:mike'`).get()).toEqual({
      reason: 'lichess_closed',
    });
    expect(db.sqlite.prepare(`SELECT count(*) AS n FROM lead_outreach`).get()).toEqual({ n: 0 });
    await expect(send(withToken(), { leadKey: 'lichess:mike', segment: 'demo_only', text: 'Hi' })).rejects.toMatchObject({
      status: 409,
      code: 'unreachable',
    });
    expect(calls).toHaveLength(1);
  });

  it("mark / unmark can't-message round-trips through the lead list", async () => {
    await handlers['admin.markUnreachable'].handler(ctx(), { leadKey: 'chesscom:yan' });
    await handlers['admin.markUnreachable'].handler(ctx(), { leadKey: 'chesscom:yan' }); // idempotent
    const row = db.sqlite.prepare(`SELECT reason FROM lead_unreachable WHERE lead_key = 'chesscom:yan'`).get();
    expect(row).toEqual({ reason: 'manual' });
    await handlers['admin.unmarkUnreachable'].handler(ctx(), { leadKey: 'chesscom:yan' });
    expect(db.sqlite.prepare(`SELECT count(*) AS n FROM lead_unreachable`).get()).toEqual({ n: 0 });
  });

  it('lichessHandleFromLeadKey only accepts lichess handles', () => {
    expect(lichessHandleFromLeadKey('lichess:Some_Player-1')).toBe('Some_Player-1');
    expect(lichessHandleFromLeadKey('lichess:../x')).toBeNull();
    expect(lichessHandleFromLeadKey('user:abc')).toBeNull();
  });
});
