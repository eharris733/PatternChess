import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import { ADMIN_EMAILS } from '../../../src/auth/admin';
import type { AppEnv } from '../db';
import { handlers as training, srGoldEvent } from './training';
import { RENOWN_PURSES_PER_READ, handlers as gold } from './gold';
import { openTestD1, type TestD1 } from './testD1';
import { GOLD_RATES, backpay, payout, payoutBreakdown, rankPurse } from '../../../src/lib/gold';
import { localDay, trustedStreakDays, type DrillGold } from '../gold';
import { RENOWN_PURSE } from '../../../src/lib/knightRanks';

const DAY = 86_400_000;
const iso = (msFromNow = 0) => new Date(Date.now() + msFromNow).toISOString();
const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };

let db: TestD1;
const HANDLERS = { ...training, ...gold };

function call<T = unknown>(name: string, args: Record<string, unknown> = {}, u: SessionUser = alice): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user: u, request: new Request('https://x'), waitUntil: () => {} };
  return HANDLERS[name].handler(ctx, args) as Promise<T>;
}

function sql(q: string, ...params: (string | number | null)[]) {
  return db.sqlite.prepare(q).all(...params) as Record<string, unknown>[];
}

let n = 0;
function addBlunder(p: Record<string, unknown> = {}): string {
  n += 1;
  const row: Record<string, unknown> = {
    id: `b${n}`,
    user_id: alice.id,
    fen: `fen${n}`,
    kind: 'tactic',
    move_number: 10,
    played_move: 'e4',
    eval_before: 0,
    eval_after: -300,
    eval_swing: 300,
    side_to_move: 'white',
    cycle_number: 0,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: 0,
    next_drill_at: null,
    ...p,
  };
  const cols = Object.keys(row);
  db.sqlite
    .prepare(`INSERT INTO blunders (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c] as string | number | null));
  return row.id as string;
}

/** The patch the client sends after a first-try solve of a row at `cycle` (advanceSr). */
const solvedPatch = (cycle: number, timesCorrect = 0) => ({
  cycle_number: Math.min(cycle + 1, 4),
  last_drilled_at: iso(),
  next_drill_at: iso(3 * DAY),
  times_correct: timesCorrect + 1,
  times_attempted: timesCorrect + 1,
  last_drill_failed: false,
});

const balance = () => Number(sql('SELECT coalesce(sum(amount), 0) s FROM gold_ledger WHERE user_id = ?', alice.id)[0].s);

/** A drill write's gold ({ gold: DrillGold }). */
async function drill(args: Record<string, unknown>, u: SessionUser = alice): Promise<DrillGold> {
  return (await call<{ gold: DrillGold }>('blunders.updateAfterDrill', args, u)).gold;
}
const earned = async (args: Record<string, unknown>, u: SessionUser = alice) => (await drill(args, u)).earned;
function payoutBreakdownOf(base: number, gear: number, streak: number, combo: number) {
  return payoutBreakdown(base, { baron: false, gear, streak, combo });
}
/** A brand-new player's first pay: no streak before the first training, no gear, no combo yet. */
const day1 = (base: number, baron = false) => payout(base, { baron });
const combo = () => Number(sql('SELECT gold_combo c FROM profiles WHERE id = ?', alice.id)[0].c);
const missPatch = { cycle_number: 0, next_drill_at: iso(DAY), times_correct: 0, times_attempted: 1, last_drill_failed: true };

beforeEach(async () => {
  db = await openTestD1();
  const now = iso();
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(alice.id, alice.name, alice.email!, now, now);
  db.sqlite
    .prepare('INSERT INTO profiles (id, referral_code, email_unsub_token, created_at, daily_positions_goal) VALUES (?, ?, ?, ?, ?)')
    .run(alice.id, 'rc-alice', 'tok-alice', now, 10);
});

describe('drill gold', () => {
  it('pays a due first-try solve once, however often the write is retried', async () => {
    const id = addBlunder();
    const patch = solvedPatch(0);
    const g = await drill({ id, patch });
    expect(g.earned).toBe(day1(GOLD_RATES.position));
    expect(g.breakdown).toMatchObject({ base: GOLD_RATES.position, total: g.earned });
    // The row is now scheduled, so the same write again is a not-yet-due one: no pay.
    expect(await earned({ id, patch })).toBe(0);
    expect(balance()).toBe(day1(GOLD_RATES.position));
  });

  it('pays nothing for a miss', async () => {
    const id = addBlunder({ cycle_number: 2 });
    expect(await earned({ id, patch: missPatch })).toBe(0);
  });

  it('pays more for harder work: redemption, an endgame and mastery', async () => {
    const tryAgain = addBlunder({ last_drill_failed: 1 });
    expect(await earned({ id: tryAgain, patch: solvedPatch(0) })).toBe(day1(GOLD_RATES.redemption));
    const endgame = addBlunder({ kind: 'endgame' });
    // The first solve made today a training day: +5% for the 1-day streak from here on.
    expect(await earned({ id: endgame, patch: solvedPatch(0) })).toBe(payout(GOLD_RATES.endgame, { baron: false, streak: 0.05 }));
    // Third solve in a row: +20% combo on top of the streak.
    const opening = addBlunder({ kind: 'opening' });
    expect(await earned({ id: opening, patch: solvedPatch(0) })).toBe(payout(GOLD_RATES.opening, { baron: false, streak: 0.05, combo: 0.2 }));
    const lastRung = addBlunder({ cycle_number: 3, times_correct: 3 });
    expect(await earned({ id: lastRung, patch: solvedPatch(3, 3) })).toBe(payout(GOLD_RATES.mastery, { baron: false, streak: 0.05, combo: 0.2 }));
    expect(GOLD_RATES.mastery).toBeGreaterThan(GOLD_RATES.endgame);
    expect(GOLD_RATES.endgame).toBeGreaterThan(GOLD_RATES.position);
  });

  it('practice ahead pays 1 for a solve the client reports, once per item per day', async () => {
    const id = addBlunder({ next_drill_at: iso(5 * DAY), cycle_number: 1, times_correct: 1 });
    const patch = { last_drilled_at: iso() };
    expect(await earned({ id, patch, solved: true })).toBe(GOLD_RATES.practice);
    expect(await earned({ id, patch, solved: true })).toBe(0);
    expect(await earned({ id: addBlunder({ next_drill_at: iso(5 * DAY) }), patch })).toBe(0);
  });

  it('a Baron earns double', async () => {
    db.sqlite
      .prepare("INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at) VALUES (?, 'cus', 'active', ?)")
      .run(alice.id, iso());
    const g = await drill({ id: addBlunder({ kind: 'endgame' }), patch: solvedPatch(0) });
    expect(g.earned).toBe(day1(GOLD_RATES.endgame, true));
    expect(g.breakdown).toMatchObject({ base: 15, streak: 0, baron: 15, total: 30 });
  });

  it('never pays another player for your rows', async () => {
    const id = addBlunder();
    const bob: SessionUser = { ...alice, id: 'u-bob', email: 'bob@example.com' };
    expect(await earned({ id, patch: solvedPatch(0) }, bob)).toBe(0);
  });

  it('stores what each payout was made of', async () => {
    await drill({ id: addBlunder({ kind: 'endgame' }), patch: solvedPatch(0) });
    const row = sql("SELECT amount, base, parts FROM gold_ledger WHERE user_id = ? AND reason = 'endgame'", alice.id)[0];
    expect(JSON.parse(String(row.parts))).toEqual({ base: 15, gear: 0, streak: 0, combo: 0, baron: 0, total: 15 });
    expect(row).toMatchObject({ amount: 15, base: 15 });
  });

  it('adds worn gear and the streak to a payout', async () => {
    // Legendary 'all' (+10%) and 'mastery' (+18%) gear at level V: +18% and +32%.
    for (const item of ['crown-helm', 'champions-helm']) {
      db.sqlite
        .prepare("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, ?, 5, 1, 'test', ?)")
        .run(alice.id, item, iso());
    }
    const g = await drill({ id: addBlunder({ cycle_number: 3, times_correct: 3 }), patch: solvedPatch(3, 3) });
    expect(g.breakdown).toEqual(payoutBreakdownOf(GOLD_RATES.mastery, 0.5, 0, 0));
  });
});

describe('the combo', () => {
  it('counts first-try solves in a row on the server and pays from the third', async () => {
    const first = await drill({ id: addBlunder(), patch: solvedPatch(0) });
    expect(first.combo).toBe(1);
    expect((await drill({ id: addBlunder(), patch: solvedPatch(0) })).combo).toBe(2);
    const third = await drill({ id: addBlunder({ kind: 'endgame' }), patch: solvedPatch(0) });
    expect(third.combo).toBe(3);
    expect(third.breakdown).toMatchObject({ base: 15, combo: 3, streak: 1, total: 19 });
    expect(combo()).toBe(3);
  });

  it('a first-try miss resets it, a due one judged from the patch itself', async () => {
    for (let i = 0; i < 4; i++) await drill({ id: addBlunder(), patch: solvedPatch(0) });
    expect(combo()).toBe(4);
    expect((await drill({ id: addBlunder({ cycle_number: 2 }), patch: missPatch })).combo).toBe(0);
    expect(combo()).toBe(0);
  });

  it('a practice miss resets it only when the client reports one', async () => {
    await drill({ id: addBlunder(), patch: solvedPatch(0) });
    await drill({ id: addBlunder(), patch: solvedPatch(0) });
    const early = addBlunder({ next_drill_at: iso(5 * DAY) });
    // A retry (no first-try flag either way) leaves it alone.
    expect((await drill({ id: early, patch: { last_drilled_at: iso() } })).combo).toBe(2);
    expect((await drill({ id: early, patch: { last_drilled_at: iso() }, missed: true })).combo).toBe(0);
  });

  it("can't be forged: a replayed write, a claimed combo or a not-due 'solve' twice never raise it", async () => {
    const id = addBlunder();
    await drill({ id, patch: solvedPatch(0), combo: 50 });
    expect(combo()).toBe(1);
    // The same write again (the row is scheduled now): no pay, no combo.
    await drill({ id, patch: solvedPatch(0), combo: 50 });
    expect(combo()).toBe(1);
    // A not-due row only counts its practice solve once a day.
    const early = addBlunder({ next_drill_at: iso(5 * DAY) });
    await drill({ id: early, patch: { last_drilled_at: iso() }, solved: true });
    await drill({ id: early, patch: { last_drilled_at: iso() }, solved: true });
    expect(combo()).toBe(2);
    // Practice solves keep their 1-gold base, combo or not.
    await drill({ id: addBlunder({ next_drill_at: iso(5 * DAY) }), patch: { last_drilled_at: iso() }, solved: true });
    expect(combo()).toBe(3);
    expect(sql("SELECT base FROM gold_ledger WHERE reason = 'practice'").every((r) => r.base === 1)).toBe(true);
  });
});

describe('the streak bonus', () => {
  const trainedOn = (daysAgo: number) => {
    const d = new Date(Date.now() - daysAgo * DAY).toISOString();
    db.sqlite
      .prepare('INSERT INTO training_sessions (id, user_id, started_at, local_date, blunders_attempted, blunders_correct) VALUES (?, ?, ?, ?, 5, 5)')
      .run(`s-${daysAgo}`, alice.id, d, d.slice(0, 10));
  };
  const setStored = (days: number) => sql('UPDATE profiles SET current_streak_days = ? WHERE id = ?', days, alice.id);
  const multiplier = () => call<{ streak: { days: number; counted: number; bonus: number } }>('gold.multiplier');

  it('counts only days the server saw training on, up to the stored streak + today', async () => {
    setStored(7);
    // No evidence at all (a brand-new account): no streak, no bonus.
    expect((await multiplier()).streak).toMatchObject({ counted: 0, bonus: 0 });
    for (const d of [1, 2, 3, 4, 5, 6]) trainedOn(d);
    // Not trained yet today: the streak so far, like the badge.
    expect((await multiplier()).streak).toMatchObject({ counted: 6, days: 6, bonus: 0.3 });
    trainedOn(0);
    expect((await multiplier()).streak).toMatchObject({ counted: 7, days: 7, bonus: 0.35 });
    // A claimed 3-day streak never counts more than 4, whatever the evidence.
    setStored(3);
    expect((await multiplier()).streak.counted).toBe(4);
  });

  it("counts the player's local days, the badge's day boundary (2026-12-30 audit)", async () => {
    sql("UPDATE profiles SET timezone = 'America/Los_Angeles', current_streak_days = 1 WHERE id = ?", alice.id);
    const pay = (at: string) =>
      db.sqlite
        .prepare("INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES (?, ?, 5, 5, 'position', ?, ?)")
        .run(`g-${at}`, alice.id, at, at);
    // Noon and 9pm on Dec 30 in Los Angeles: one local day, but two UTC days.
    pay('2026-12-30T20:00:00.000Z');
    pay('2026-12-31T05:00:00.000Z');
    expect(await trustedStreakDays(db, alice.id, new Date('2026-12-31T06:00:00.000Z'))).toEqual({ counted: 1, days: 1, today: true });
    expect(localDay(new Date('2026-12-31T05:00:00.000Z'), 'America/Los_Angeles')).toBe('2026-12-30');
    expect(localDay(new Date('2026-12-31T05:00:00.000Z'), 'Not/AZone')).toBe('2026-12-31');
  });

  it('bridges two missed days (the freezes) and stops at a third', async () => {
    setStored(30);
    for (const d of [1, 3, 4, 8, 9]) trainedOn(d);
    // (today not yet), 1, (2 missed), 3, 4, (5, 6, 7 missed: stop).
    expect((await multiplier()).streak.counted).toBe(3);
  });

  it('caps the bonus at 10 days (+50%) and still names the real streak', async () => {
    setStored(40);
    for (let d = 1; d <= 13; d++) trainedOn(d);
    expect((await multiplier()).streak).toEqual({ counted: 10, days: 40, bonus: 0.5, today: false });
    const g = await drill({ id: addBlunder({ cycle_number: 3, times_correct: 3 }), patch: solvedPatch(3, 3) });
    expect(g.breakdown).toMatchObject({ base: 40, streak: 20, total: 60 });
  });

  it('stacks gear, a full streak and a full combo with no total cap (each part keeps its own ceiling)', async () => {
    setStored(40);
    for (let d = 1; d <= 13; d++) trainedOn(d);
    // Legendary positions armour + an 'all' helm at level V: +32% and +18% on a position.
    for (const item of ['kingsguard-plate', 'crown-helm']) {
      db.sqlite
        .prepare("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, ?, 5, 1, 'test', ?)")
        .run(alice.id, item, iso());
    }
    sql('UPDATE profiles SET gold_combo = 9 WHERE id = ?', alice.id);
    const g = await drill({ id: addBlunder(), patch: solvedPatch(0) });
    expect(g.combo).toBe(10);
    // +50% gear, +50% streak, +100% combo = +200%: over the old +150% cap.
    expect(g.breakdown).toEqual({ base: 5, gear: 3, streak: 2, combo: 5, baron: 0, total: 15 });
  });
});

describe('srGoldEvent', () => {
  it('srGoldEvent keys a due solve by its due date, so the next due occurrence pays again', () => {
    const stored = { cycle_number: 1, next_drill_at: '2026-12-01T00:00:00.000Z', last_drill_failed: 0, times_correct: 1 };
    const e = srGoldEvent('blunders', 'b1', stored, solvedPatch(1, 1), false, new Date('2026-12-02T00:00:00Z'));
    expect(e).toEqual({ reason: 'position', ref: 'blunders:b1:2026-12-01T00:00:00.000Z' });
  });
});

describe('gold.state', () => {
  it('pays back-pay for earlier training once, and rank purses for ranks held', async () => {
    addBlunder({ times_correct: 6, cycle_number: 4 });
    addBlunder({ kind: 'opening', times_correct: 2 });
    // 30 positions over 3 days: Page (rank 2) needs 25 and 2 days.
    for (const [d, k] of [['2026-12-01', 10], ['2026-12-02', 10], ['2026-12-03', 10]] as const) {
      db.sqlite
        .prepare('INSERT INTO training_sessions (id, user_id, started_at, ended_at, local_date, blunders_attempted, blunders_correct) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(`s-${d}`, alice.id, `${d}T10:00:00.000Z`, `${d}T10:10:00.000Z`, d, k, k);
    }
    const owed = backpay({ positions: 6, openings: 2, endgames: 0, mastered: 1 });
    const first = await call<{ balance: number; rank: number; paid: unknown[] }>('gold.state');
    expect(first.rank).toBe(2);
    expect(first.paid).toEqual([
      { reason: 'backpay', amount: owed },
      { reason: 'rank', amount: rankPurse(2), rank: 2 },
    ]);
    expect(first.balance).toBe(owed + rankPurse(2));
    const again = await call<{ balance: number; paid: unknown[] }>('gold.state');
    expect(again.paid).toEqual([]);
    expect(again.balance).toBe(first.balance);
  });
});

describe('back-pay after gold has already paid', () => {
  const pay = (reason: string, count: number) => {
    for (let i = 0; i < count; i++)
      db.sqlite
        .prepare('INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES (?, ?, 5, 5, ?, ?, ?)')
        .run(`pre-${reason}-${i}`, alice.id, reason, `pre-${i}`, iso());
  };

  it('pays only for the solves from before gold', async () => {
    addBlunder({ times_correct: 6, cycle_number: 4 });
    pay('position', 2);
    pay('mastery', 1);
    const res = await call<{ paid: Array<{ reason: string; amount: number }> }>('gold.state');
    expect(res.paid).toEqual([{ reason: 'backpay', amount: backpay({ positions: 3, openings: 0, endgames: 0, mastered: 0 }) }]);
  });

  it('pays a new player no back-pay for solves gold already paid', async () => {
    addBlunder({ times_correct: 3 });
    pay('position', 3);
    expect((await call<{ paid: unknown[] }>('gold.state')).paid).toEqual([]);
  });
});

describe('a broken payout', () => {
  it('never fails the drill it rides on', async () => {
    const id = addBlunder({ times_correct: 0, times_attempted: 0, cycle_number: 0 });
    db.sqlite.exec('DROP TABLE gold_ledger');
    await call('blunders.updateAfterDrill', { id, patch: { cycle_number: 1, times_correct: 1, times_attempted: 1, last_drill_failed: false } });
    expect(sql('SELECT times_correct FROM blunders WHERE id = ?', id)).toEqual([{ times_correct: 1 }]);
  });
});

describe('admin.goldBackfill', () => {
  const admin: SessionUser = { ...alice, id: 'u-admin', email: ADMIN_EMAILS[0] };
  type Backfill = { dryRun: boolean; players: Array<{ userId: string; backpay: number; rank: number; gold: number }>; gold: number; next: string | null };

  it('dry-runs by default, then pays veterans once, the same as their own gold.state read', async () => {
    addBlunder({ times_correct: 6, cycle_number: 4 });
    const owed = backpay({ positions: 6, openings: 0, endgames: 0, mastered: 1 });
    const dry = await call<Backfill>('admin.goldBackfill', {}, admin);
    expect(dry).toMatchObject({ dryRun: true, gold: owed, next: null });
    expect(balance()).toBe(0);
    const paid = await call<Backfill>('admin.goldBackfill', { dryRun: false }, admin);
    expect(paid.players).toEqual([{ userId: alice.id, backpay: owed, rank: 1, gold: owed }]);
    expect(balance()).toBe(owed);
    // Paid: no longer listed, and the player's own read pays nothing twice.
    expect((await call<Backfill>('admin.goldBackfill', { dryRun: false }, admin)).players).toEqual([]);
    expect((await call<{ paid: unknown[] }>('gold.state')).paid).toEqual([]);
  });

  it('is admin-only (the endpoint checks it)', () => {
    expect(HANDLERS['admin.goldBackfill'].auth).toBe('admin');
  });
});

describe('gold.state Renown', () => {
  /** 365 training days whose positions add up to `total`. */
  function trainedYear(total: number) {
    const ins = db.sqlite.prepare('INSERT INTO training_sessions (id, user_id, started_at, ended_at, local_date, blunders_attempted, blunders_correct) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (let d = 0; d < 365; d++) {
      const day = new Date(Date.UTC(2025, 0, 1) + d * DAY).toISOString().slice(0, 10);
      const k = d === 0 ? total - 364 : 1;
      ins.run(`s-${day}`, alice.id, `${day}T10:00:00.000Z`, `${day}T10:10:00.000Z`, day, k, 1);
    }
  }
  const renownPaid = (paid: Array<{ renown?: number }>) => paid.filter((p) => p.renown).map((p) => p.renown);

  it('pays a purse for every Renown star past Blade of the Board, once each', async () => {
    trainedYear(13000 + 2000 * 3 + 500); // Blade of the Board ★3
    const first = await call<{ rank: number; renown: number; paid: Array<{ reason: string; amount: number; renown?: number }> }>('gold.state');
    expect(first.rank).toBe(12);
    expect(first.renown).toBe(3);
    expect(renownPaid(first.paid)).toEqual([1, 2, 3]);
    expect(first.paid.filter((p) => p.renown).every((p) => p.reason === 'rank' && p.amount === RENOWN_PURSE)).toBe(true);
    const again = await call<{ paid: unknown[] }>('gold.state');
    expect(again.paid).toEqual([]);
    expect(Number(sql("SELECT count(*) n FROM gold_ledger WHERE user_id = ? AND ref LIKE 'renown:%'", alice.id)[0].n)).toBe(3);
  });

  it('pays no Renown below the top rank, and spreads a big backlog over reads', async () => {
    trainedYear(12000);
    expect(renownPaid((await call<{ paid: Array<{ renown?: number }> }>('gold.state')).paid)).toEqual([]);
    db.sqlite.prepare('UPDATE training_sessions SET blunders_attempted = blunders_attempted + ? WHERE id = ?').run(1000 + 2000 * (RENOWN_PURSES_PER_READ + 5), 's-2025-01-01');
    const a = renownPaid((await call<{ paid: Array<{ renown?: number }> }>('gold.state')).paid);
    expect(a).toHaveLength(RENOWN_PURSES_PER_READ);
    const b = renownPaid((await call<{ paid: Array<{ renown?: number }> }>('gold.state')).paid);
    expect(b).toEqual([21, 22, 23, 24, 25]);
  });
});

describe('gold.claimDaily', () => {
  const today = iso().slice(0, 10);
  const session = (attempted: number) =>
    db.sqlite
      .prepare('INSERT INTO training_sessions (id, user_id, started_at, local_date, blunders_attempted, blunders_correct) VALUES (?, ?, ?, ?, ?, ?)')
      .run(`s${attempted}-${Math.random()}`, alice.id, iso(), today, attempted, attempted);

  it("pays once today's positions reach the goal, and only once", async () => {
    session(6);
    expect(await call('gold.claimDaily', { localDate: today })).toMatchObject({ gold: 0 });
    session(4);
    // Today's sessions are the day's training: the 1-day streak applies.
    expect(await call('gold.claimDaily', { localDate: today })).toMatchObject({ gold: payout(GOLD_RATES.daily_plan, { baron: false, streak: 0.05 }) });
    expect(await call('gold.claimDaily', { localDate: today })).toMatchObject({ gold: 0 });
  });

  it('refuses a date that is not today anywhere', async () => {
    await expect(call('gold.claimDaily', { localDate: '2020-01-01' })).rejects.toThrow(/not today/);
  });
});
