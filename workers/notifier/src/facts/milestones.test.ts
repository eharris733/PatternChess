import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import { RARITY_MIN_PLAYERS as APP_RARITY_MIN } from '../../../../functions/_shared/rpc/achievements';
import { decide } from '../rules/index';
import { candidateFacts } from './core';
import {
  MASTERED_CYCLE,
  MASTERED_REVIEW_DAYS,
  RARE_PCT,
  RARITY_MIN_PLAYERS,
  milestoneLoader,
  milestonesDecisionLoader,
  rungCrossed,
  score,
  streakMilestone,
} from './milestones';
import type { LoaderRow } from './types';

// facts/milestones.ts against the real D1 schema.

const H = 3_600_000;
const D = 24 * H;
// Tuesday 2026-12-01 18:00 in New York.
const NOW = new Date('2026-12-01T23:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');

let db: TestD1;
let n = 0;
const uid = (i: number) => `${String(i).padStart(8, '0')}-2222-4222-8222-222222222222`;
const A = uid(1);

function exec(sql: string, ...params: unknown[]) {
  db.sqlite.prepare(sql).run(...params);
}

function addUser(id: string, profile: Record<string, unknown> = {}) {
  exec('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)', id, id, `${id}@x.io`, ago(200 * D), ago(200 * D));
  const row: Record<string, unknown> = {
    id,
    created_at: ago(200 * D),
    timezone: 'America/New_York',
    email_unsub_token: `${id.slice(0, 8)}-0000-4000-8000-000000000000`,
    referral_code: `c${id.slice(1, 8)}`,
    ...profile,
  };
  const cols = Object.keys(row);
  db.sqlite.prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as string | number | null));
}

function addBlunder(userId: string, over: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = {
    id: `b${++n}`,
    user_id: userId,
    fen: `fen-${n}`,
    move_number: 10,
    played_move: 'e2e4',
    eval_before: 0,
    eval_after: -300,
    eval_swing: 300,
    side_to_move: 'white',
    kind: 'tactic',
    created_at: ago(90 * D),
    next_drill_at: ago(H),
    ...over,
  };
  const cols = Object.keys(row);
  db.sqlite.prepare(`INSERT INTO blunders (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as string | number | null));
}

/** A row that just reached the mastered rung `drilledAgo` ago (next review 56 days later). */
function justMastered(userId: string, drilledAgo = D, over: Record<string, unknown> = {}) {
  const last = NOW.getTime() - drilledAgo;
  addBlunder(userId, {
    cycle_number: 4,
    times_correct: 4,
    times_attempted: 4,
    last_drilled_at: new Date(last).toISOString(),
    next_drill_at: new Date(last + MASTERED_REVIEW_DAYS * D).toISOString(),
    ...over,
  });
}

function addSession(userId: string, startedAgo: number, attempted: number) {
  exec(
    'INSERT INTO training_sessions (id, user_id, started_at, local_date, blunders_attempted) VALUES (?, ?, ?, ?, ?)',
    `s${++n}`,
    userId,
    ago(startedAgo),
    '2026-11-30',
    attempted,
  );
}

function addAchievement(userId: string, id: string, earnedAgo: number) {
  exec('INSERT INTO user_achievements (user_id, achievement_id, earned_at) VALUES (?, ?, ?)', userId, id, ago(earnedAgo));
}

function rarity(players: number, pct: Record<string, number>) {
  exec('INSERT INTO achievement_rarity_cache (id, payload) VALUES (1, ?)', JSON.stringify({ players, pct, computedAt: NOW.toISOString() }));
}

async function milestones(): Promise<Map<string, string[]>> {
  const facts = await candidateFacts(db, NOW, null);
  const m = await milestonesDecisionLoader.load(db, facts, NOW);
  return new Map([...m].map(([k, v]) => [k, v.map((x) => x.id)]));
}

beforeEach(async () => {
  db = await openTestD1();
  n = 0;
});
afterEach(() => db.close());

describe('parity with the app', () => {
  // PATH_RUNGS (shared with reportMath.ts) is parity-tested in reportMath.test.ts.
  it('the mastered rung and maintenance gap, the rarity floor', () => {
    const blunder = src('src/models/blunder.ts');
    expect(MASTERED_REVIEW_DAYS).toBe(Number(/MASTERED_REVIEW_DAYS = (\d+)/.exec(blunder)![1]));
    expect(MASTERED_CYCLE).toBe(/SPACED_REPETITION_DAYS = \[([^\]]+)\]/.exec(blunder)![1].split(',').length);
    expect(RARITY_MIN_PLAYERS).toBe(APP_RARITY_MIN);
    expect(RARE_PCT).toBe(Number(/RARE_PCT = (\d+)/.exec(src('src/hooks/useAchievementRarity.ts'))![1]));
  });
});

describe('pure helpers', () => {
  it('streak milestones count for three days after reaching them', () => {
    expect([6, 7, 8, 9, 10].map(streakMilestone)).toEqual([null, 7, 7, 7, null]);
    expect([29, 30, 32, 33, 100, 101].map(streakMilestone)).toEqual([null, 30, 30, null, 100, 100]);
  });
  it('the highest rung crossed', () => {
    expect(rungCrossed(8, 13)).toBe(10);
    expect(rungCrossed(5, 30)).toBe(25);
    expect(rungCrossed(10, 24)).toBeNull();
    expect(rungCrossed(990, 1200)).toBe(1000);
  });
  it('orders big ones first', () => {
    const ids = [
      { kind: 'streak', count: 7 },
      { kind: 'path-rung', count: 10 },
      { kind: 'first-mastered' },
      { kind: 'streak', count: 30 },
      { kind: 'rare-achievement', rarityPct: 2 },
      { kind: 'path-rung', count: 500 },
      { kind: 'streak', count: 100 },
    ] as const;
    const sorted = [...ids].sort((a, b) => score(b) - score(a)).map((x) => `${x.kind}${'count' in x ? x.count : ''}`);
    expect(sorted).toEqual(['streak100', 'path-rung500', 'rare-achievement', 'streak30', 'first-mastered', 'path-rung10', 'streak7']);
  });
});

describe('milestonesDecisionLoader', () => {
  it('streaks: reached in the last few days and still alive', async () => {
    addUser(uid(1), { current_streak_days: 7, last_drill_local_date: '2026-12-01' });
    addUser(uid(2), { current_streak_days: 31, last_drill_local_date: '2026-11-30' });
    addUser(uid(3), { current_streak_days: 7, last_drill_local_date: '2026-11-28' }); // lapsed
    addUser(uid(4), { current_streak_days: 12, last_drill_local_date: '2026-12-01' }); // 7 was days ago
    const m = await milestones();
    expect(m.get(uid(1))).toEqual(['streak-7']);
    expect(m.get(uid(2))).toEqual(['streak-30']);
    expect(m.has(uid(3))).toBe(false);
    expect(m.has(uid(4))).toBe(false);
  });

  it('path rungs: crossed in the window only (no backlog)', async () => {
    addUser(uid(1));
    addSession(uid(1), 5 * D, 8);
    addSession(uid(1), D, 5);
    addUser(uid(2));
    addSession(uid(2), 10 * D, 30); // crossed 10 and 25 long ago
    addSession(uid(2), D, 4);
    addUser(uid(3));
    addSession(uid(3), D, 60); // a big first day: 50 is the one
    const m = await milestones();
    expect(m.get(uid(1))).toEqual(['path-rung-10']);
    expect(m.has(uid(2))).toBe(false);
    expect(m.get(uid(3))).toEqual(['path-rung-50']);
  });

  it('first mastered: just reached, and nothing mastered before', async () => {
    addUser(uid(1));
    justMastered(uid(1));
    addUser(uid(2)); // a second mastery: one was mastered weeks ago
    justMastered(uid(2));
    justMastered(uid(2), 30 * D);
    addUser(uid(3)); // a maintenance repeat of a clean run (5 right, no misses)
    justMastered(uid(3), D, { times_correct: 5, times_attempted: 5 });
    addUser(uid(4)); // practised ahead: drilled recently, next review not 56 days out
    addBlunder(uid(4), { cycle_number: 4, times_correct: 4, times_attempted: 4, last_drilled_at: ago(D), next_drill_at: ago(-20 * D) });
    addUser(uid(5)); // mastered after a reset (missed once along the way)
    justMastered(uid(5), D, { times_correct: 6, times_attempted: 7 });
    addUser(uid(6)); // mastered 4 days ago: too old
    justMastered(uid(6), 4 * D);
    const m = await milestones();
    expect(m.get(uid(1))).toEqual(['first-mastered']);
    expect(m.has(uid(2))).toBe(false);
    expect(m.has(uid(3))).toBe(false);
    expect(m.has(uid(4))).toBe(false);
    expect(m.get(uid(5))).toEqual(['first-mastered']);
    expect(m.has(uid(6))).toBe(false);
  });

  it('rare achievements: under 5%, 20+ players, recorded after the first batch', async () => {
    rarity(40, { 'master-100': 2.5, 'review-1000': 10, 'streak-30': 1, 'time-50h': 3 });
    addUser(uid(1));
    addAchievement(uid(1), 'connect-lichess', 30 * D);
    addAchievement(uid(1), 'master-100', D);
    addAchievement(uid(1), 'review-1000', D); // common: no
    addAchievement(uid(1), 'streak-30', D); // a milestone of its own: no
    addUser(uid(2)); // everything recorded at once: an old account's backlog
    addAchievement(uid(2), 'master-100', D);
    addAchievement(uid(2), 'time-50h', D);
    const facts = await candidateFacts(db, NOW, null);
    const m = await milestonesDecisionLoader.load(db, facts, NOW);
    expect(m.get(uid(1))).toEqual([
      expect.objectContaining({ id: 'ach-master-100', kind: 'rare-achievement', title: 'Memory Palace', description: 'Master 100 positions.', rarityPct: 2.5 }),
    ]);
    expect(m.has(uid(2))).toBe(false);
  });

  it('no rarity under 20 players (as the app hides it)', async () => {
    rarity(19, { 'master-100': 2.5 });
    addUser(uid(1), { current_streak_days: 7, last_drill_local_date: '2026-12-01' });
    addAchievement(uid(1), 'connect-lichess', 30 * D);
    addAchievement(uid(1), 'master-100', D);
    const facts = await candidateFacts(db, NOW, null);
    const m = await milestonesDecisionLoader.load(db, facts, NOW);
    expect(m.get(uid(1))).toEqual([expect.objectContaining({ id: 'streak-7', rarityPct: null })]);
  });

  it('several at once, best first, with the rarity of the matching achievement', async () => {
    rarity(50, { 'streak-30': 3, 'master-1': 40 });
    addUser(A, { current_streak_days: 30, last_drill_local_date: '2026-12-01' });
    justMastered(A);
    addSession(A, D, 12);
    const facts = await candidateFacts(db, NOW, null);
    const list = (await milestonesDecisionLoader.load(db, facts, NOW)).get(A)!;
    expect(list.map((x) => x.id)).toEqual(['streak-30', 'first-mastered', 'path-rung-10']);
    expect(list[0]).toMatchObject({ count: 30, nextAt: 100, rarityPct: 3, label: '30-day streak' });
    expect(list[1]).toMatchObject({ rarityPct: 40 });
    expect(list[2]).toMatchObject({ count: 10, nextAt: 25 });
  });

  it('batches over more than 90 players', async () => {
    for (let i = 1; i <= 95; i++) {
      addUser(uid(i));
      addSession(uid(i), D, 11);
    }
    expect((await milestones()).size).toBe(95);
  });
});

describe('milestoneLoader', () => {
  it('resolves the decided milestone and the mastered position (SAN, opening)', async () => {
    addUser(A, { current_streak_days: 7, last_drill_local_date: '2026-12-01' });
    exec(
      `INSERT INTO games (id, user_id, platform, username, opponent, pgn, external_game_id, played_at, opening_name)
       VALUES ('g1', ?, 'lichess', 'me', 'them', '1. e4', 'x1', ?, 'Italian Game')`,
      A,
      ago(60 * D),
    );
    justMastered(A, D, { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', played_move: 'b1c3', move_number: 3, game_id: 'g1' });
    const facts = await candidateFacts(db, NOW, null);
    const row = (meta: Record<string, unknown> | null): LoaderRow => ({ userId: A, facts: facts[0], decision: { ...decide(facts[0], NOW), meta }, kind: 'milestone' });

    const mastered = (await milestoneLoader.load(db, [row({ milestone: 'first-mastered' })], NOW)).get(A)!;
    expect(mastered).toMatchObject({
      id: 'first-mastered',
      position: { playedSan: 'Nc3', moveNumber: 3, openingName: 'Italian Game', timesCorrect: 4, sideToMove: 'white' },
    });
    expect((await milestoneLoader.load(db, [row({ milestone: 'streak-7' })], NOW)).get(A)).toMatchObject({ id: 'streak-7', count: 7 });
    expect((await milestoneLoader.load(db, [row({ milestone: 'path-rung-50' })], NOW)).has(A)).toBe(false);
    // A preview (no meta) shows the best one.
    expect((await milestoneLoader.load(db, [row(null)], NOW)).get(A)?.id).toBe('first-mastered');
  });
});
