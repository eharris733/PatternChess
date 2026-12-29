import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { handlers as training, srGoldEvent } from './training';
import { handlers as gold } from './gold';
import { openTestD1, type TestD1 } from './testD1';
import { GOLD_RATES, backpay, rankPurse } from '../../../src/lib/gold';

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
    expect(await call('blunders.updateAfterDrill', { id, patch })).toEqual({ gold: GOLD_RATES.position });
    // The row is now scheduled, so the same write again is a not-yet-due one: no pay.
    expect(await call('blunders.updateAfterDrill', { id, patch })).toEqual({ gold: 0 });
    expect(balance()).toBe(GOLD_RATES.position);
  });

  it('pays nothing for a miss', async () => {
    const id = addBlunder({ cycle_number: 2 });
    const patch = { cycle_number: 0, next_drill_at: iso(DAY), times_correct: 0, times_attempted: 1, last_drill_failed: true };
    expect(await call('blunders.updateAfterDrill', { id, patch })).toEqual({ gold: 0 });
  });

  it('pays more for harder work: redemption, an endgame and mastery', async () => {
    const tryAgain = addBlunder({ last_drill_failed: 1 });
    expect(await call('blunders.updateAfterDrill', { id: tryAgain, patch: solvedPatch(0) })).toEqual({ gold: GOLD_RATES.redemption });
    const endgame = addBlunder({ kind: 'endgame' });
    expect(await call('blunders.updateAfterDrill', { id: endgame, patch: solvedPatch(0) })).toEqual({ gold: GOLD_RATES.endgame });
    const opening = addBlunder({ kind: 'opening' });
    expect(await call('blunders.updateAfterDrill', { id: opening, patch: solvedPatch(0) })).toEqual({ gold: GOLD_RATES.opening });
    const lastRung = addBlunder({ cycle_number: 3, times_correct: 3 });
    expect(await call('blunders.updateAfterDrill', { id: lastRung, patch: solvedPatch(3, 3) })).toEqual({ gold: GOLD_RATES.mastery });
    expect(GOLD_RATES.mastery).toBeGreaterThan(GOLD_RATES.endgame);
    expect(GOLD_RATES.endgame).toBeGreaterThan(GOLD_RATES.position);
  });

  it('practice ahead pays 1 for a solve the client reports, once per item per day', async () => {
    const id = addBlunder({ next_drill_at: iso(5 * DAY), cycle_number: 1, times_correct: 1 });
    const patch = { last_drilled_at: iso() };
    expect(await call('blunders.updateAfterDrill', { id, patch, solved: true })).toEqual({ gold: GOLD_RATES.practice });
    expect(await call('blunders.updateAfterDrill', { id, patch, solved: true })).toEqual({ gold: 0 });
    expect(await call('blunders.updateAfterDrill', { id: addBlunder({ next_drill_at: iso(5 * DAY) }), patch })).toEqual({ gold: 0 });
  });

  it('a Baron earns double', async () => {
    db.sqlite
      .prepare("INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at) VALUES (?, 'cus', 'active', ?)")
      .run(alice.id, iso());
    expect(await call('blunders.updateAfterDrill', { id: addBlunder(), patch: solvedPatch(0) })).toEqual({ gold: 2 * GOLD_RATES.position });
  });

  it('never pays another player for your rows', async () => {
    const id = addBlunder();
    const bob: SessionUser = { ...alice, id: 'u-bob', email: 'bob@example.com' };
    expect(await call('blunders.updateAfterDrill', { id, patch: solvedPatch(0) }, bob)).toEqual({ gold: 0 });
  });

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
    expect(await call('gold.claimDaily', { localDate: today })).toMatchObject({ gold: GOLD_RATES.daily_plan });
    expect(await call('gold.claimDaily', { localDate: today })).toMatchObject({ gold: 0 });
  });

  it('refuses a date that is not today anywhere', async () => {
    await expect(call('gold.claimDaily', { localDate: '2020-01-01' })).rejects.toThrow(/not today/);
  });
});
