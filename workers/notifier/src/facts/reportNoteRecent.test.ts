// Feature 3 (noteLoader), 6 (reportDeltaLoader) and 9 (recentLoader) against
// the real D1 schema (node:sqlite shim).
import { beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import { noteLoader } from './note';
import { recentLoader } from './recent';
import { reportDeltaLoader } from './report';
import type { CandidateFacts, LoaderRow } from './types';

const H = 3_600_000;
const D = 24 * H;
// Sunday 2026-11-29 18:00 in New York (Monday 08:00 in Tokyo).
const NOW = new Date('2026-11-29T23:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let db: TestD1;
let n = 0;

function exec(sql: string, ...params: unknown[]) {
  db.sqlite.prepare(sql).run(...params);
}

function insert(table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  db.sqlite
    .prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c] as string | number | null));
}

function addUser(id: string, timezone = 'America/New_York') {
  exec('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)', id, id, `${id}@example.com`, ago(90 * D), ago(90 * D));
  insert('profiles', { id, created_at: ago(90 * D), timezone, referral_code: `r${++n}` });
}

function addGame(userId: string, playedAt: string, over: Record<string, unknown> = {}): string {
  const id = `g${++n}`;
  insert('games', {
    id,
    user_id: userId,
    platform: 'lichess',
    username: 'me',
    opponent: 'them',
    pgn: '1. e4',
    external_game_id: `ext${n}`,
    played_at: playedAt,
    rated: 1,
    user_rating: 1500,
    time_control: '180+2',
    time_category: 'blitz',
    ...over,
  });
  return id;
}

function addBlunder(userId: string, over: Record<string, unknown> = {}): string {
  const id = `b${++n}`;
  insert('blunders', {
    id,
    user_id: userId,
    fen: `8/8/8/4k3/8/8/4P3/4K3 w - - 0 ${n}`,
    move_number: 10,
    played_move: 'e4',
    eval_before: 0,
    eval_after: -300,
    eval_swing: 300,
    side_to_move: 'white',
    kind: 'tactic',
    created_at: ago(30 * D),
    ...over,
  });
  return id;
}

function addSession(userId: string, startedAgo: number, minutes: number, attempted: number, correct: number, localDate: string) {
  insert('training_sessions', {
    id: `s${++n}`,
    user_id: userId,
    started_at: ago(startedAgo),
    ended_at: ago(startedAgo - minutes * 60_000),
    local_date: localDate,
    blunders_attempted: attempted,
    blunders_correct: correct,
  });
}

const row = (userId: string, timezone: string | null = 'America/New_York', kind: LoaderRow['kind'] = 'weekly_report'): LoaderRow => ({
  userId,
  facts: { id: userId, timezone } as CandidateFacts,
  decision: { kind } as LoaderRow['decision'],
  kind,
});

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

beforeEach(async () => {
  db = await openTestD1();
  n = 0;
});

// --- feature 3 -------------------------------------------------------------------

describe('noteLoader', () => {
  it("reads the row for the player's local week (Monday), per timezone", async () => {
    addUser(U1, 'America/New_York'); // Sunday 18:00 -> week of Mon 11-23
    addUser(U2, 'Asia/Tokyo'); // already Monday 11-30 -> week of 11-30
    for (const u of [U1, U2]) {
      insert('email_notes', { user_id: u, week_start: '2026-11-23', body: `last week ${u.slice(0, 2)}`, source: 'claude' });
      insert('email_notes', { user_id: u, week_start: '2026-11-16', body: 'older', source: 'template' });
    }
    insert('email_notes', { user_id: U2, week_start: '2026-11-30', body: 'this week', source: 'template' });
    const got = await noteLoader.load(db as unknown as D1Database, [row(U1), row(U2, 'Asia/Tokyo')], NOW);
    expect(got.get(U1)).toEqual({ body: 'last week 11', source: 'claude' });
    expect(got.get(U2)).toEqual({ body: 'this week', source: 'template' });
  });

  it('no note for the week = nothing (never an older week)', async () => {
    addUser(U1, 'Pacific/Kiritimati'); // UTC+14: Monday 11-30 already
    insert('email_notes', { user_id: U1, week_start: '2026-11-23', body: 'stale', source: 'claude' });
    const got = await noteLoader.load(db as unknown as D1Database, [row(U1, 'Pacific/Kiritimati')], NOW);
    expect(got.size).toBe(0);
  });

  it('an unknown timezone counts as UTC', async () => {
    addUser(U1, 'Not/AZone');
    insert('email_notes', { user_id: U1, week_start: '2026-11-23', body: 'utc week', source: 'claude' });
    const got = await noteLoader.load(db as unknown as D1Database, [row(U1, 'Not/AZone')], NOW);
    expect(got.get(U1)?.body).toBe('utc week');
  });

  it('batches over more than 90 players', async () => {
    const ids = Array.from({ length: 95 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const id of ids) {
      addUser(id);
      insert('email_notes', { user_id: id, week_start: '2026-11-23', body: `note ${id.slice(-3)}`, source: 'claude' });
    }
    const got = await noteLoader.load(db as unknown as D1Database, ids.map((id) => row(id)), NOW);
    expect(got.size).toBe(95);
    expect(got.get(ids[94])?.body).toBe('note 094');
  });
});

// --- feature 6 -------------------------------------------------------------------

describe('reportDeltaLoader', () => {
  it('last week, rungs, motif, toughest and personal bests', async () => {
    addUser(U1);
    // This week: 3 days, 22 attempted, 20 solved. Before: 10 + 6 + 4 = 20 attempted.
    addSession(U1, 1 * D, 20, 8, 8, '2026-11-28');
    addSession(U1, 2 * D, 20, 8, 7, '2026-11-27');
    addSession(U1, 3 * D, 20, 6, 5, '2026-11-26');
    addSession(U1, 8 * D, 15, 10, 6, '2026-11-21'); // week before
    addSession(U1, 9 * D, 10, 0, 0, '2026-11-20'); // a session with nothing solved: not an active day
    addSession(U1, 15 * D, 10, 6, 4, '2026-11-14');
    addSession(U1, 30 * D, 10, 4, 2, '2026-10-30');
    addGame(U1, ago(9 * D));
    addGame(U1, ago(10 * D));
    addGame(U1, ago(2 * D)); // this week: not "previous"
    // Drilled this week: three forks (one missed), a tough endgame position.
    for (const failed of [0, 0, 1]) addBlunder(U1, { motifs: '["missedFork"]', last_drilled_at: ago(2 * D), last_drill_failed: failed });
    const tough = addBlunder(U1, { kind: 'endgame', last_drilled_at: ago(1 * D), last_drill_failed: 1, times_attempted: 5, times_correct: 1 });
    // Mastered the week before.
    addBlunder(U1, { cycle_number: 4, last_drilled_at: ago(10 * D) });

    const got = (await reportDeltaLoader.load(db as unknown as D1Database, [row(U1)], NOW)).get(U1)!;
    expect(got.previous).toEqual({ solved: 6, attempted: 10, minutes: 25, activeDays: 1, newlyMastered: 1, gamesPlayed: 2 });
    // 20 -> 42 positions: rungs 10 (reached before) ... 25 climbed; next 50.
    expect(got.rungsClimbed).toBe(1);
    expect(got.nextRungAt).toBe(50);
    expect(got.toNextRung).toBe(8);
    expect(got.motifSuccess).toEqual({ motif: 'Missed fork', solved: 2, attempted: 3, prevSolved: 0, prevAttempted: 0 });
    expect(got.toughest).toMatchObject({ blunderId: tough, misses: 4 });
    expect(got.personalBests).toEqual(['most-solved-week', 'most-active-days', 'most-minutes-week']);
  });

  it('a first week: zeros for last week, no records', async () => {
    addUser(U1);
    addSession(U1, 1 * D, 10, 5, 5, '2026-11-28');
    const got = (await reportDeltaLoader.load(db as unknown as D1Database, [row(U1)], NOW)).get(U1)!;
    expect(got.previous).toEqual({ solved: 0, attempted: 0, minutes: 0, activeDays: 0, newlyMastered: 0, gamesPlayed: 0 });
    expect(got.personalBests).toEqual([]);
    expect(got.motifSuccess).toBeNull();
    expect(got.toughest).toBeNull();
    expect(got.rungsClimbed).toBe(0);
  });

  it('keeps players apart', async () => {
    addUser(U1);
    addUser(U2);
    addSession(U1, 8 * D, 10, 10, 9, '2026-11-21');
    addSession(U2, 8 * D, 10, 3, 1, '2026-11-21');
    const got = await reportDeltaLoader.load(db as unknown as D1Database, [row(U1), row(U2)], NOW);
    expect(got.get(U1)?.previous.solved).toBe(9);
    expect(got.get(U2)?.previous.solved).toBe(1);
  });
});

// --- feature 9 -------------------------------------------------------------------

describe('recentLoader', () => {
  it("counts yesterday's games and blunders in local time", async () => {
    addUser(U1, 'America/New_York'); // yesterday = 11-28 local = [11-28T05:00Z, 11-29T05:00Z)
    addGame(U1, '2026-11-28T04:30:00.000Z'); // 11-27 23:30 local: the day before
    const g1 = addGame(U1, '2026-11-28T05:30:00.000Z');
    const g2 = addGame(U1, '2026-11-29T04:59:00.000Z');
    const g3 = addGame(U1, '2026-11-29T06:00:00.000Z'); // today
    addBlunder(U1, { game_id: g1 });
    addBlunder(U1, { game_id: g2 });
    addBlunder(U1, { game_id: g2, kind: 'opening' }); // not a blunder for this count
    addBlunder(U1, { game_id: g2, retired_at: ago(H) }); // retired by the deeper pass
    addBlunder(U1, { game_id: g3 });
    const got = (await recentLoader.load(db as unknown as D1Database, [row(U1, 'America/New_York', 'daily_plan')], NOW)).get(U1)!;
    expect(got.gamesYesterday).toBe(2);
    expect(got.blundersYesterday).toBe(2);
  });

  it('a timezone ahead of UTC moves the window', async () => {
    addUser(U1, 'Asia/Tokyo'); // now Monday 08:00; yesterday = 11-29 local = [11-28T15:00Z, 11-29T15:00Z)
    addGame(U1, '2026-11-28T14:00:00.000Z');
    addGame(U1, '2026-11-28T16:00:00.000Z');
    addGame(U1, '2026-11-29T16:00:00.000Z');
    const got = (await recentLoader.load(db as unknown as D1Database, [row(U1, 'Asia/Tokyo', 'daily_plan')], NOW)).get(U1)!;
    expect(got.gamesYesterday).toBe(1);
  });

  it('rating now vs a week ago in the most-played rated time control', async () => {
    addUser(U1);
    addGame(U1, ago(8 * D), { user_rating: 1400 }); // older than a week
    addGame(U1, ago(6 * D), { user_rating: 1500 });
    addGame(U1, ago(3 * D), { user_rating: 1512 });
    addGame(U1, ago(1 * D), { user_rating: 1531 });
    addGame(U1, ago(2 * D), { user_rating: 1800, time_category: 'rapid', time_control: '600+0' });
    addGame(U1, ago(2 * D), { user_rating: 2000, rated: 0 });
    const got = (await recentLoader.load(db as unknown as D1Database, [row(U1, 'America/New_York', 'daily_plan')], NOW)).get(U1)!;
    expect(got).toMatchObject({ ratingNow: 1531, ratingWeekAgo: 1500, timeControl: 'blitz' });
  });

  it('no games: zeros and no rating', async () => {
    addUser(U1);
    const got = (await recentLoader.load(db as unknown as D1Database, [row(U1, 'America/New_York', 'daily_plan')], NOW)).get(U1)!;
    expect(got).toEqual({ gamesYesterday: 0, blundersYesterday: 0, ratingNow: null, ratingWeekAgo: null, timeControl: null });
  });
});
