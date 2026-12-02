import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { handlers } from './profile';
import { openTestD1, type TestD1 } from './testD1';

// profile.updateStreak stamps when freezes were spent (0016), for the
// notifier's streak_saved email (workers/notifier/src/facts/streak.ts).

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
let db: TestD1;

function call(name: string, args: Record<string, unknown>) {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user: alice, request: new Request('https://x'), waitUntil: () => {} };
  return handlers[name].handler(ctx, args);
}

const row = () =>
  db.sqlite
    .prepare("SELECT streak_freeze_spent_on d, streak_freeze_spent_days n, streak_freezes_used u FROM profiles WHERE id = 'u-alice'")
    .get() as { d: string | null; n: number; u: number };

beforeEach(async () => {
  db = await openTestD1();
  const t = new Date().toISOString();
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run('u-alice', 'Alice', 'alice@example.com', t, t);
  db.sqlite.prepare("INSERT INTO profiles (id, referral_code, email_unsub_token, streak_freezes) VALUES ('u-alice', 'codealic', 'tok-a', 2)").run();
});
afterEach(() => db.close());

const base = { currentStreakDays: 9, longestStreakDays: 9, timezone: 'America/New_York' };

describe('profile.updateStreak freeze stamp', () => {
  it('starts empty', () => {
    expect(row()).toEqual({ d: null, n: 0, u: 0 });
  });

  it('stamps the day the freezes were spent and how many', async () => {
    await call('profile.updateStreak', { ...base, lastDrillLocalDate: '2026-12-02', streakFreezes: 1, freezesUsed: 1 });
    expect(row()).toEqual({ d: '2026-12-02', n: 1, u: 1 });
    await call('profile.updateStreak', { ...base, currentStreakDays: 10, lastDrillLocalDate: '2026-12-05', streakFreezes: 0, freezesUsed: 2 });
    expect(row()).toEqual({ d: '2026-12-05', n: 2, u: 3 });
  });

  it('leaves the stamp alone when no freeze is spent', async () => {
    await call('profile.updateStreak', { ...base, lastDrillLocalDate: '2026-12-02', streakFreezes: 1, freezesUsed: 1 });
    await call('profile.updateStreak', { ...base, currentStreakDays: 10, lastDrillLocalDate: '2026-12-03', freezesUsed: 0 });
    await call('profile.updateStreak', { ...base, currentStreakDays: 11, lastDrillLocalDate: '2026-12-04' });
    expect(row()).toEqual({ d: '2026-12-02', n: 1, u: 1 });
  });
});
