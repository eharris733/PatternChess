import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import { handlers as profileRpc } from '../../../../functions/_shared/rpc/profile';
import type { AppEnv } from '../../../../functions/_shared/db';
import { computeNextStreak, MAX_STREAK_FREEZES as APP_MAX, STREAK_FREEZE_EVERY_DAYS as APP_EVERY } from '../../../../src/services/streakService';
import { decide } from '../rules/index';
import { candidateFacts } from './core';
import { MAX_STREAK_FREEZES, nextFreezeAt, STREAK_FREEZE_EVERY_DAYS, streakDecisionLoader, streakFactsLoader } from './streak';
import type { LoaderRow } from './types';

// facts/streak.ts: freeze use as the app records it, and the streak facts.

// Thursday 2026-12-03 18:00 in New York.
const NOW = new Date('2026-12-03T23:00:00.000Z');
const U = '11111111-3333-4333-8333-333333333333';
let db: TestD1;

beforeEach(async () => {
  db = await openTestD1();
  const t = '2026-09-01T00:00:00.000Z';
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(U, 'Ada', 'ada@x.io', t, t);
  db.sqlite
    .prepare(
      "INSERT INTO profiles (id, created_at, referral_code, email_unsub_token, timezone, current_streak_days, longest_streak_days, last_drill_local_date, streak_freezes) VALUES (?, ?, 'cada0001', '11111111-0000-4000-8000-000000000000', 'America/New_York', 9, 9, '2026-11-30', 1)",
    )
    .run(U, t);
});
afterEach(() => db.close());

describe('constants', () => {
  it('match the app streak rule', () => {
    expect(STREAK_FREEZE_EVERY_DAYS).toBe(APP_EVERY);
    expect(MAX_STREAK_FREEZES).toBe(APP_MAX);
  });
});

describe('nextFreezeAt', () => {
  it('is the next multiple of 7, or null at the cap', () => {
    expect(nextFreezeAt(0, 0)).toBe(7);
    expect(nextFreezeAt(6, 1)).toBe(7);
    expect(nextFreezeAt(7, 1)).toBe(14);
    expect(nextFreezeAt(13, 0)).toBe(14);
    expect(nextFreezeAt(20, 2)).toBeNull();
  });
  it('agrees with computeNextStreak on when a freeze is banked', () => {
    for (const freezes of [0, 1]) {
      for (let streak = 1; streak < 30; streak++) {
        const next = computeNextStreak(
          { currentStreakDays: streak, longestStreakDays: streak, lastDrillLocalDate: '2026-12-02', timezone: 'UTC', streakFreezes: freezes },
          new Date('2026-12-03T12:00:00Z'),
        );
        expect(next.freezeEarned, `streak ${streak}`).toBe(nextFreezeAt(streak, freezes) === streak + 1);
      }
    }
  });
});

describe('freeze use, end to end', () => {
  it('a comeback that spends a freeze is stamped by profile.updateStreak and read by the loaders', async () => {
    // Trained Nov 30, missed Dec 1, back Dec 2: computeNextStreak spends one freeze.
    const next = computeNextStreak(
      { currentStreakDays: 9, longestStreakDays: 9, lastDrillLocalDate: '2026-11-30', timezone: 'America/New_York', streakFreezes: 1 },
      new Date('2026-12-02T20:00:00Z'),
    );
    expect(next).toMatchObject({ freezesUsed: 1, currentStreakDays: 10, lastDrillLocalDate: '2026-12-02', streakFreezes: 0 });
    const user = { id: U, email: 'ada@x.io', name: 'Ada', image: null, provider: 'google' as const };
    await profileRpc['profile.updateStreak'].handler(
      { db, env: { DB: db } as unknown as AppEnv, user, request: new Request('https://x'), waitUntil: () => {} },
      { ...next },
    );

    const facts = await candidateFacts(db, NOW, null);
    expect((await streakDecisionLoader.load(db, facts, NOW)).get(U)).toEqual({ freezeUsedOn: '2026-12-02', freezeDays: 1 });

    const d = decide(facts[0], NOW, { streak: { freezeUsedOn: '2026-12-02', freezeDays: 1 }, sentKeys: new Set() });
    expect(d).toMatchObject({ kind: 'streak_saved', dedupeKey: 'streak_saved:2026-12-02', streak: 10 });
    const row: LoaderRow = { userId: U, facts: facts[0], decision: d, kind: 'streak_saved' };
    expect((await streakFactsLoader.load(db, [row], NOW)).get(U)).toEqual({
      longest: 10,
      nextFreezeAt: 14,
      freezeUsedOn: '2026-12-02',
      freezeDays: 1,
    });
  });

  it('nothing for a player who never spent one since 0016', async () => {
    const facts = await candidateFacts(db, NOW, null);
    expect((await streakDecisionLoader.load(db, facts, NOW)).size).toBe(0);
    const row: LoaderRow = { userId: U, facts: facts[0], decision: decide(facts[0], NOW), kind: 'streak_at_risk' };
    expect((await streakFactsLoader.load(db, [row], NOW)).get(U)).toEqual({ longest: 9, nextFreezeAt: 7, freezeUsedOn: null });
  });
});
