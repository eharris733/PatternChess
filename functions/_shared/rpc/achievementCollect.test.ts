import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { handlers as achievements } from './achievements';
import { BOOK_DEPTH_PLY_SQL, longestSessionRun } from '../achievementGold';
import { BOOK_DEPTH_PLY } from '../../../src/chess/openingDeviation';
import { openTestD1, type TestD1 } from './testD1';
import { ACHIEVEMENT_GOLD_TIERS, UNVERIFIED_ACHIEVEMENT_GOLD, achievementGold } from '../../../src/lib/achievements';

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
let db: TestD1;
const ALL = achievements;

function call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user: alice, request: new Request('https://x'), waitUntil: () => {} };
  return ALL[name].handler(ctx, args) as Promise<T>;
}
const sql = (q: string, ...p: (string | number | null)[]) => db.sqlite.prepare(q).all(...p) as Record<string, unknown>[];
const balance = () => Number(sql('SELECT coalesce(sum(amount), 0) s FROM gold_ledger WHERE user_id = ?', alice.id)[0].s);
let g = 0;
const session = (startedAt: string, attempted: number, correct = attempted) =>
  db.sqlite
    .prepare(
      'INSERT INTO training_sessions (id, user_id, started_at, ended_at, blunders_attempted, blunders_correct, local_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(`s${++g}`, alice.id, startedAt, startedAt, attempted, correct, startedAt.slice(0, 10));
const recordAch = (id: string, at = '2026-12-01T00:00:00.000Z') =>
  db.sqlite.prepare('INSERT INTO user_achievements (user_id, achievement_id, earned_at) VALUES (?, ?, ?)').run(alice.id, id, at);
const blunder = (n: number, opts: { correct?: number; cycle?: number; kind?: string } = {}) => {
  for (let i = 0; i < n; i++) {
    db.sqlite
      .prepare(
        `INSERT INTO blunders (id, user_id, fen, kind, times_correct, times_attempted, cycle_number, created_at,
           move_number, played_move, eval_before, eval_after, eval_swing, side_to_move)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10, 'e4', 0, -300, 300, 'white')`,
      )
      .run(`b${++g}`, alice.id, `fen-${g}`, opts.kind ?? 'tactic', opts.correct ?? 0, opts.correct ?? 0, opts.cycle ?? 0, new Date().toISOString());
  }
};
async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? 'error';
  }
  return 'resolved';
}

beforeEach(async () => {
  db = await openTestD1();
  const now = new Date().toISOString();
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(alice.id, alice.name, alice.email!, now, now);
  db.sqlite.prepare('INSERT INTO profiles (id, referral_code, email_unsub_token, created_at) VALUES (?, ?, ?, ?)').run(alice.id, 'rc', 'tok', now);
});

describe('achievements.ready + achievements.collect', () => {
  type Payout = { paid: { id: string; amount: number }[]; total: number; balance: number; ready: { id: string; amount: number }[] };
  type Ready = { ready: { id: string; amount: number }[]; collected: { id: string; amount: number; at: string }[] };
  const ready = () => call<Ready>('achievements.ready');
  /** Collects everything that is ready (the dashboard's Collect all). */
  const collectAll = async (): Promise<Payout> => {
    const ids = (await ready()).ready.map((r) => r.id);
    return ids.length ? call<Payout>('achievements.collect', { ids }) : { paid: [], total: 0, balance: balance(), ready: [] };
  };

  it('nothing pays until the player collects', async () => {
    blunder(1, { correct: 1 });
    const r = await ready();
    expect(r.ready.map((p) => p.id)).toEqual(['review-1']);
    expect(r.ready[0].amount).toBe(achievementGold('review-1'));
    expect(r.collected).toEqual([]);
    expect(balance()).toBe(0);
  });

  it('collect pays only the ids asked for, once each, and lists the rest as ready', async () => {
    blunder(1, { correct: 1 });
    db.sqlite.prepare("UPDATE profiles SET lichess_username = 'alice' WHERE id = ?").run(alice.id);
    const one = await call<Payout>('achievements.collect', { ids: ['review-1'] });
    expect(one.paid).toEqual([{ id: 'review-1', amount: achievementGold('review-1') }]);
    expect(one.ready.map((p) => p.id)).toEqual(['connect-lichess']);
    expect(one.balance).toBe(achievementGold('review-1'));
    // A double click, or the same Collect in a second tab.
    const twice = await Promise.all([
      call<Payout>('achievements.collect', { ids: ['review-1'] }),
      call<Payout>('achievements.collect', { ids: ['review-1'] }),
    ]);
    expect(twice.flatMap((p) => p.paid)).toEqual([]);
    expect(balance()).toBe(achievementGold('review-1'));
    const r = await ready();
    expect(r.collected.map((c) => c.id)).toEqual(['review-1']);
  });

  it('an achievement paid automatically before the Collect step counts as collected', async () => {
    blunder(1, { correct: 1 });
    db.sqlite
      .prepare("INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES ('old', ?, 25, 25, 'achievement', 'review-1', '2026-12-30T10:00:00.000Z')")
      .run(alice.id);
    const r = await ready();
    expect(r.ready).toEqual([]);
    expect(r.collected).toEqual([{ id: 'review-1', amount: 25, at: '2026-12-30T10:00:00.000Z' }]);
    const again = await call<Payout>('achievements.collect', { ids: ['review-1'] });
    expect(again.paid).toEqual([]);
    expect(balance()).toBe(25);
  });

  it('refuses a call without ids and ignores unknown or unearned ones', async () => {
    expect(await rejects(call('achievements.collect', {}))).toBe('bad_request');
    const r = await call<Payout>('achievements.collect', { ids: ['nope', 'master-50', 42] });
    expect(r.paid).toEqual([]);
    expect(balance()).toBe(0);
  });


  it('pays verified achievements on the server count, once each (the back-pay)', async () => {
    blunder(1, { correct: 1 });
    db.sqlite.prepare("UPDATE profiles SET lichess_username = 'alice' WHERE id = ?").run(alice.id);
    const first = await collectAll();
    expect(first.paid.map((p) => p.id).sort()).toEqual(['connect-lichess', 'review-1']);
    expect(first.total).toBe(achievementGold('connect-lichess') + achievementGold('review-1'));
    expect(first.balance).toBe(first.total);
    const again = await collectAll();
    expect(again.paid).toEqual([]);
    expect(balance()).toBe(first.total);
  });

  it('never pays a verified achievement the client claims but the server count misses', async () => {
    recordAch('master-50');
    recordAch('review-1000');
    const r = await call<Payout>('achievements.collect', { ids: ['master-50', 'review-1000'] });
    expect(r.paid).toEqual([]);
  });

  it('pays a recorded unverifiable achievement at most the cap', async () => {
    recordAch('rating-200');
    recordAch('share-25');
    const r = await collectAll();
    expect(r.paid.map((p) => [p.id, p.amount]).sort()).toEqual([
      ['rating-200', UNVERIFIED_ACHIEVEMENT_GOLD],
      ['share-25', UNVERIFIED_ACHIEVEMENT_GOLD],
    ]);
    expect(ACHIEVEMENT_GOLD_TIERS[4]).toBeGreaterThan(UNVERIFIED_ACHIEVEMENT_GOLD);
  });

  it('caps the stored streak by the days the server saw training', async () => {
    db.sqlite.prepare('UPDATE profiles SET longest_streak_days = 30 WHERE id = ?').run(alice.id);
    for (let d = 1; d <= 7; d++) session(`2026-12-${String(d).padStart(2, '0')}T10:00:00.000Z`, 1, 0);
    const r = await collectAll();
    const ids = r.paid.map((p) => p.id);
    expect(ids).toContain('streak-3');
    expect(ids).toContain('streak-7');
    expect(ids).not.toContain('streak-14');
    expect(ids).not.toContain('streak-30');
  });

  it('pays mastery from the blunders table', async () => {
    blunder(10, { correct: 5, cycle: 4 });
    const ids = (await collectAll()).paid.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['master-1', 'master-10', 'review-1', 'review-50']));
    expect(ids).not.toContain('master-25');
  });
});

describe('longestSessionRun', () => {
  it('bridges up to two missed days, like streak freezes', () => {
    expect(longestSessionRun([])).toBe(0);
    expect(longestSessionRun(['2026-12-01'])).toBe(1);
    expect(longestSessionRun(['2026-12-01', '2026-12-02', '2026-12-03'])).toBe(3);
    expect(longestSessionRun(['2026-12-01', '2026-12-04'])).toBe(4);
    expect(longestSessionRun(['2026-12-01', '2026-12-05', '2026-12-06'])).toBe(2);
  });
});

it("counts book depth on the server at the client's ply", () => {
  expect(BOOK_DEPTH_PLY_SQL).toBe(BOOK_DEPTH_PLY);
});
