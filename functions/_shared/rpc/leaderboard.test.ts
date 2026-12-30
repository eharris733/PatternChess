import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  __test,
  cached,
  cachedRanking,
  computeLandingStats,
  computePublicLeaderboard,
  eloGainedByUser,
  isoWeekStart,
  landingStatsCurrent,
  handlers,
  mainCategoryRating,
  monotonicLandingStats,
  rankByValue,
  RANKING_STALE_MS,
  RANKING_TTL_MS,
  rankingStore,
  supporterBadge,
  type Ranking,
} from './leaderboard';
import type { AppEnv } from '../db';
import { openTestD1, type TestD1 } from './testD1';
import { AVATAR_OPTIONS, defaultAvatar } from '../../../src/lib/avatar';
import { ELO_GAINED_SQL } from '../ratingSql';

describe('isoWeekStart', () => {
  it('returns Monday 00:00 UTC', () => {
    expect(isoWeekStart(new Date('2026-11-22T03:00:00Z')).toISOString()).toBe('2026-11-16T00:00:00.000Z'); // Sunday
    expect(isoWeekStart(new Date('2026-11-16T00:00:00Z')).toISOString()).toBe('2026-11-16T00:00:00.000Z'); // Monday
    expect(isoWeekStart(new Date('2026-11-18T23:59:59Z')).toISOString()).toBe('2026-11-16T00:00:00.000Z');
  });
});

describe('supporterBadge', () => {
  it('mirrors supporter_badge()', () => {
    expect(supporterBadge(undefined)).toBeNull();
    expect(supporterBadge({ status: 'active', first_supported_at: '2026-01-01' })).toBe('supporter');
    expect(supporterBadge({ status: 'past_due', first_supported_at: null })).toBe('supporter');
    expect(supporterBadge({ status: 'canceled', first_supported_at: '2026-01-01' })).toBe('early');
    expect(supporterBadge({ status: 'none', first_supported_at: null })).toBeNull();
  });
});

describe('rankByValue', () => {
  it('drops non-positive values and breaks ties by user id', () => {
    const r = rankByValue([
      { user_id: 'b', value: 5 },
      { user_id: 'a', value: 5 },
      { user_id: 'c', value: 0 },
      { user_id: 'd', value: 9 },
    ]);
    expect(r.map((x) => [x.rank, x.item.user_id])).toEqual([
      [1, 'd'],
      [2, 'a'],
      [3, 'b'],
    ]);
  });
});

describe('mainCategoryRating', () => {
  it('picks the most-played category, newest rating in it', () => {
    expect(
      mainCategoryRating([
        { played_at: '2026-11-20', user_rating: 1500, category: 'blitz' },
        { played_at: '2026-11-19', user_rating: 1700, category: 'rapid' },
        { played_at: '2026-11-18', user_rating: 1690, category: 'rapid' },
        { played_at: '2026-11-17', user_rating: 1490, category: 'blitz' },
        { played_at: '2026-11-16', user_rating: 1680, category: 'rapid' },
        { played_at: '2026-11-15', user_rating: 1000, category: null },
      ]),
    ).toEqual({ category: 'rapid', rating: 1700 });
  });
  it('breaks count ties by the most recent game', () => {
    expect(
      mainCategoryRating([
        { played_at: '2026-11-20', user_rating: 1500, category: 'blitz' },
        { played_at: '2026-11-19', user_rating: 1700, category: 'rapid' },
      ]),
    ).toEqual({ category: 'blitz', rating: 1500 });
  });
  it('is null without categorised games', () => {
    expect(mainCategoryRating([{ played_at: 'x', user_rating: 1, category: null }])).toBeNull();
  });
});

// --- against the real D1 schema (node:sqlite) --------------------------------

let db: TestD1;
const NOW = new Date('2026-11-22T12:00:00.000Z'); // Sunday

function addUser(id: string, p: Record<string, unknown> = {}) {
  db.sqlite
    .prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)`)
    .run(id, id, `${id}@example.com`, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const row: Record<string, unknown> = { id, created_at: '2026-01-01T00:00:00.000Z', referral_code: id.padEnd(8, 'x'), ...p };
  const cols = Object.keys(row);
  db.sqlite
    .prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c] as string | number | null));
}

let n = 0;
function addBlunder(userId: string, p: Record<string, unknown>) {
  n += 1;
  const row: Record<string, unknown> = {
    id: `b${n}`,
    user_id: userId,
    fen: `fen${n}`,
    kind: 'tactic',
    move_number: 10,
    played_move: 'e4',
    eval_before: 0,
    eval_after: -300,
    eval_swing: 300,
    side_to_move: 'white',
    ...p,
  };
  const cols = Object.keys(row);
  db.sqlite
    .prepare(`INSERT INTO blunders (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c] as string | number | null));
}

function addGame(userId: string, playedAt: string, rating: number, tc = '300+0', platform = 'lichess', rated = 1) {
  n += 1;
  const cat = tc.includes('/') ? 'classical' : Number(tc.split('+')[0]) < 180 ? 'bullet' : Number(tc.split('+')[0]) < 600 ? 'blitz' : 'rapid';
  db.sqlite
    .prepare(
      `INSERT INTO games (id, user_id, platform, username, opponent, pgn, time_control, time_category, rated, user_rating, played_at, external_game_id)
       VALUES (?, ?, ?, 'me', 'opp', '', ?, ?, ?, ?, ?, ?)`,
    )
    .run(`g${n}`, userId, platform, tc, cat, rated, rating, playedAt, `ext${n}`);
}

function addSession(userId: string, startedAt: string, correct: number) {
  n += 1;
  db.sqlite
    .prepare(
      `INSERT INTO training_sessions (id, user_id, started_at, local_date, blunders_attempted, blunders_correct) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(`s${n}`, userId, startedAt, startedAt.slice(0, 10), correct, correct);
}

beforeEach(async () => {
  db = await openTestD1();
  n = 0;
});
afterEach(() => db.close());

describe('leaderboard (SQLite)', () => {
  it('carries the chess title the server read, on both boards', async () => {
    addUser('u1', { lichess_username: 'eagle', chess_title: 'NM' });
    addUser('u2', { lichess_username: 'pawn' });
    addBlunder('u1', { times_correct: 3 });
    addBlunder('u2', { times_correct: 2 });
    addSession('u1', '2026-11-21T10:00:00.000Z', 4);
    const board = await __test.leaderboard(db, 'u2', 'solved', 'all', 20, NOW);
    expect(board.rows.map((r) => r.title)).toEqual(['NM', null]);
    expect((await computePublicLeaderboard(db, NOW)).rows.map((r) => r.title)).toEqual(['NM']);
  });

  it('solved: lifetime sums times_correct, week sums sessions since Monday; opt-outs excluded', async () => {
    addUser('u1', { lichess_username: 'Alpha', flair: 'f1' });
    addUser('u2', { chesscom_username: 'beta' });
    addUser('u3', { display_name: 'Gamma', leaderboard_opt_out: 1 });
    addBlunder('u1', { times_correct: 3 });
    addBlunder('u1', { times_correct: 4 });
    addBlunder('u2', { times_correct: 10 });
    addBlunder('u3', { times_correct: 50 });
    addSession('u1', '2026-11-17T10:00:00.000Z', 6);
    addSession('u2', '2026-11-15T10:00:00.000Z', 9); // before Monday
    db.sqlite.prepare(`INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at) VALUES ('u2', 'cus', 'active', '2026-11-01T00:00:00.000Z')`).run();

    const all = await __test.leaderboard(db, 'u1', 'solved', 'all', 20, NOW);
    expect(all.since).toBeNull();
    expect(all.rows).toEqual([
      { rank: 1, label: 'beta', value: 10, isMe: false, flair: null, supporter: 'supporter', title: null, avatar: expect.any(Object) },
      { rank: 2, label: 'Alpha', value: 7, isMe: true, flair: 'f1', supporter: null, title: null, avatar: expect.any(Object) },
    ]);
    expect(all.me).toMatchObject({ rank: 2, value: 7, isMe: true });

    const week = await __test.leaderboard(db, 'u2', 'solved', 'week', 20, NOW);
    expect(week.since).toBe('2026-11-16T00:00:00.000Z');
    expect(week.rows.map((r) => [r.label, r.value])).toEqual([['Alpha', 6]]);
    expect(week.me).toBeNull();
  });

  it("returns each player's stored avatar, and a generated one for players without", async () => {
    const base = defaultAvatar('u1');
    const pick = AVATAR_OPTIONS.hair.find((o) => o.id !== base.hair)!.id;
    const stored = { ...base, hair: pick };
    addUser('u1', { lichess_username: 'Alpha', avatar: JSON.stringify(stored) });
    addUser('u2', { lichess_username: 'beta' });
    addBlunder('u1', { times_correct: 5 });
    addBlunder('u2', { times_correct: 3 });
    const res = await __test.leaderboard(db, 'u2', 'solved', 'all', 20, NOW);
    expect(res.rows.find((r) => r.label === 'Alpha')!.avatar).toEqual(stored);
    expect(res.rows.find((r) => r.label === 'beta')!.avatar).toEqual(defaultAvatar('u2'));
  });

  it('mastered, openings, endgames and streak', async () => {
    addUser('u1', { lichess_username: 'a', longest_streak_days: 12, current_streak_days: 2 });
    addUser('u2', { lichess_username: 'b', longest_streak_days: 3, current_streak_days: 3 });
    addBlunder('u1', { cycle_number: 4, times_attempted: 5, times_correct: 4, last_drilled_at: '2026-11-17T00:00:00.000Z' });
    addBlunder('u1', { cycle_number: 4, times_attempted: 5, times_correct: 3 }); // 60% recall
    addBlunder('u2', { cycle_number: 5, times_attempted: 2, times_correct: 2, last_drilled_at: '2026-11-01T00:00:00.000Z' });
    addBlunder('u1', { kind: 'opening', times_correct: 2, last_drilled_at: '2026-11-18T00:00:00.000Z', last_drill_failed: 0 });
    addBlunder('u2', { kind: 'opening', times_correct: 5, last_drilled_at: '2026-11-18T00:00:00.000Z', last_drill_failed: 1 });
    addBlunder('u2', { kind: 'endgame', times_correct: 1, last_drilled_at: '2026-11-19T00:00:00.000Z', last_drill_failed: 0 });

    const m = await __test.leaderboard(db, 'u1', 'mastered', 'all', 20, NOW);
    expect(m.rows.map((r) => [r.label, r.value])).toEqual([['a', 1], ['b', 1]]);
    const mw = await __test.leaderboard(db, 'u1', 'mastered', 'week', 20, NOW);
    expect(mw.rows.map((r) => [r.label, r.value])).toEqual([['a', 1]]);

    const o = await __test.leaderboard(db, 'u1', 'openings', 'all', 20, NOW);
    expect(o.rows.map((r) => [r.label, r.value])).toEqual([['b', 5], ['a', 2]]);
    const ow = await __test.leaderboard(db, 'u1', 'openings', 'week', 20, NOW);
    expect(ow.rows.map((r) => [r.label, r.value])).toEqual([['a', 1]]);

    const e = await __test.leaderboard(db, 'u1', 'endgames', 'week', 20, NOW);
    expect(e.rows.map((r) => [r.label, r.value])).toEqual([['b', 1]]);

    const s = await __test.leaderboard(db, 'u1', 'streak', 'all', 1, NOW);
    expect(s.rows.map((r) => [r.label, r.value])).toEqual([['a', 12]]);
    expect(s.me).toMatchObject({ rank: 1 });
    const sw = await __test.leaderboard(db, 'u1', 'streak', 'week', 20, NOW);
    expect(sw.rows.map((r) => [r.label, r.value])).toEqual([['b', 3], ['a', 2]]);
  });

  it('elo: positive latest − start per (platform, account, rating pool) series with ≥ 3 games after joining', async () => {
    addUser('u1', { lichess_username: 'a', created_at: '2026-06-01T00:00:00.000Z' });
    addGame('u1', '2026-05-01T00:00:00.000Z', 1490); // before joining: settles the series, not counted
    addGame('u1', '2026-07-01T00:00:00.000Z', 1500);
    addGame('u1', '2026-08-01T00:00:00.000Z', 1490);
    addGame('u1', '2026-11-20T00:00:00.000Z', 1505); // blitz +5
    addGame('u1', '2026-07-01T00:00:00.000Z', 1800, '900+10');
    addGame('u1', '2026-08-01T00:00:00.000Z', 1790, '900+10');
    addGame('u1', '2026-09-01T00:00:00.000Z', 1780, '900+10'); // rapid −20 → 0
    addGame('u1', '2026-07-01T00:00:00.000Z', 1200, '60+0');
    addGame('u1', '2026-11-21T00:00:00.000Z', 1210, '60+0'); // bullet: only 2 games
    addGame('u1', '2026-11-21T00:00:00.000Z', 9999, '300+0', 'lichess', 0); // unrated
    const all = await __test.leaderboard(db, 'u1', 'elo', 'all', 20, NOW);
    expect(all.rows.map((r) => r.value)).toEqual([5]);
    const stats = await computeLandingStats(db, NOW);
    expect(stats).toMatchObject({ eloGained: 5, eloRule: 2 });
  });

  it('elo: ratings in different site pools are separate series (chess.com Daily, lichess 8+0 = rapid)', async () => {
    addUser('u1', { chesscom_username: 'a', created_at: '2026-06-01T00:00:00.000Z' });
    // chess.com: 30-minute live games are rapid, Daily is its own rating. The
    // old time_category bucket "classical" mixed them: 1168 → 1833.
    addGame('u1', '2026-07-01T00:00:00.000Z', 1168, '1800', 'chess.com');
    addGame('u1', '2026-07-02T00:00:00.000Z', 1175, '1800', 'chess.com');
    addGame('u1', '2026-07-03T00:00:00.000Z', 1180, '1800', 'chess.com'); // rapid +12
    addGame('u1', '2026-07-04T00:00:00.000Z', 1820, '1/86400', 'chess.com');
    addGame('u1', '2026-07-05T00:00:00.000Z', 1825, '1/259200', 'chess.com');
    addGame('u1', '2026-07-06T00:00:00.000Z', 1833, '1/86400', 'chess.com'); // daily +13
    // lichess: 8+0 is rapid (480 s), 5+0 blitz. Mixed they read 1400 → 1700.
    addUser('u2', { lichess_username: 'b', created_at: '2026-06-01T00:00:00.000Z' });
    addGame('u2', '2026-07-01T00:00:00.000Z', 1400, '300+0');
    addGame('u2', '2026-07-02T00:00:00.000Z', 1410, '300+0');
    addGame('u2', '2026-07-03T00:00:00.000Z', 1700, '480+0');
    addGame('u2', '2026-07-04T00:00:00.000Z', 1705, '480+0');
    addGame('u2', '2026-07-05T00:00:00.000Z', 1712, '480+0'); // rapid +12; blitz has 2 games
    const gains = await eloGainedByUser(db, '');
    expect(Object.fromEntries(gains)).toEqual({ u1: 25, u2: 12 });
  });

  it('elo: a new account counts from its first settled game, not its provisional start', async () => {
    addUser('u1', { lichess_username: 'a', created_at: '2026-06-01T00:00:00.000Z' });
    // A fresh lichess classical pool: 1500, then swings of 100+ while it converges.
    const ratings = [1500, 1652, 1741, 1705, 1760, 1731, 1745, 1752, 1740, 1755, 1762];
    ratings.forEach((r, i) => addGame('u1', `2026-07-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`, r, '1800+0'));
    // Settled from 1731 (next changes +14, +7, −12): 1762 − 1731 = 31, never 262.
    expect((await eloGainedByUser(db, '')).get('u1')).toBe(31);
  });

  it('elo: a series that never settles counts nothing', async () => {
    addUser('u1', { chesscom_username: 'a', created_at: '2026-06-01T00:00:00.000Z' });
    [437, 512, 640, 794].forEach((r, i) => addGame('u1', `2026-07-0${i + 1}T00:00:00.000Z`, r, '600', 'chess.com'));
    expect((await eloGainedByUser(db, '')).get('u1')).toBeUndefined();
  });

  it('elo: two accounts on one site are two series', async () => {
    addUser('u1', { chesscom_username: 'new', created_at: '2026-01-01T00:00:00.000Z' });
    const add = (account: string, day: number, rating: number) => {
      n += 1;
      db.sqlite
        .prepare(
          `INSERT INTO games (id, user_id, platform, username, opponent, pgn, time_control, rated, user_rating, played_at, external_game_id)
           VALUES (?, 'u1', 'chess.com', ?, 'opp', '', '300', 1, ?, ?, ?)`,
        )
        .run(`g${n}`, account, rating, `2026-07-${String(day).padStart(2, '0')}T00:00:00.000Z`, `ext${n}`);
    };
    // The old account at ~400, then a second account at ~1350: one series read +950.
    [400, 405, 410].forEach((r, i) => add('Old', i + 1, r));
    [1350, 1355, 1360].forEach((r, i) => add('NEW', i + 10, r));
    expect((await eloGainedByUser(db, '')).get('u1')).toBe(20);
  });

  it('elo: the week window counts from the first game in it, settled on the whole history', async () => {
    addUser('u1', { lichess_username: 'a', created_at: '2026-01-01T00:00:00.000Z' });
    [1500, 1505, 1510, 1515].forEach((r, i) => addGame('u1', `2026-11-0${i + 1}T00:00:00.000Z`, r));
    [1530, 1520, 1545].forEach((r, i) => addGame('u1', `2026-11-${17 + i}T00:00:00.000Z`, r)); // this week
    const week = await __test.leaderboard(db, 'u1', 'elo', 'week', 20, NOW);
    expect(week.rows.map((r) => r.value)).toEqual([15]);
  });

  it('elo: the query reads only the covering index (never the PGN-carrying rows)', () => {
    const plan = db.sqlite
      .prepare(`EXPLAIN QUERY PLAN ${ELO_GAINED_SQL}`)
      .all('') as { detail: string }[];
    const games = plan.map((p) => p.detail).filter((d) => /\bg\b|games/.test(d) && /SCAN|SEARCH/.test(d));
    expect(games.join('\n')).toMatch(/COVERING INDEX games_rating_pool_idx/);
  });
});

describe('leaderboard ranking cache', () => {
  beforeEach(() => {
    __test.rankingMemory.clear();
  });
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  const ranking = (computedAt: Date, value = 1): Ranking => ({
    since: null,
    computedAt: computedAt.toISOString(),
    players: [{ rank: 1, user_id: 'u1', label: 'a', flair: null, avatar: null, value }],
  });

  it('serves a fresh ranking without recomputing, and recomputes after the TTL', async () => {
    const store = rankingStore(null);
    let calls = 0;
    const compute = (t: Date) => async () => ranking(t, ++calls);
    expect((await cachedRanking(store, 'k', compute(NOW), NOW)).players[0].value).toBe(1);
    expect((await cachedRanking(store, 'k', compute(at(60_000)), at(60_000))).players[0].value).toBe(1);
    expect(calls).toBe(1);
    const later = at(RANKING_TTL_MS + 1);
    expect((await cachedRanking(store, 'k', compute(later), later)).players[0].value).toBe(2);
  });

  it('serves the stored ranking when a recompute fails, and throws with nothing usable', async () => {
    const store = rankingStore(null);
    await cachedRanking(store, 'k', async () => ranking(NOW, 7), NOW);
    const busy = async (): Promise<Ranking> => {
      throw new Error('D1_ERROR: D1 DB is overloaded.');
    };
    const later = at(RANKING_TTL_MS + 1);
    expect((await cachedRanking(store, 'k', busy, later)).players[0].value).toBe(7);
    await expect(cachedRanking(store, 'k', busy, at(RANKING_STALE_MS + 1))).rejects.toThrow('overloaded');
    await expect(cachedRanking(store, 'other', busy, NOW)).rejects.toThrow('overloaded');
  });

  it('leaderboard.get caches per metric × window and keys the week by its Monday', async () => {
    addUser('u1', { lichess_username: 'a' });
    addBlunder('u1', { times_correct: 2 });
    const store = rankingStore(null);
    const first = await __test.leaderboard(db, 'u1', 'solved', 'all', 20, NOW, store);
    addBlunder('u1', { times_correct: 3 });
    const cachedRes = await __test.leaderboard(db, 'u1', 'solved', 'all', 20, at(60_000), store);
    expect(first.rows[0].value).toBe(2);
    expect(cachedRes.rows[0].value).toBe(2);
    expect(cachedRes.me).toMatchObject({ isMe: true, value: 2 });
    const refreshed = await __test.leaderboard(db, 'u1', 'solved', 'all', 20, at(RANKING_TTL_MS + 1), store);
    expect(refreshed.rows[0].value).toBe(5);

    addSession('u1', '2026-11-17T10:00:00.000Z', 4); // week of Monday 16 Nov
    const sundayNight = new Date('2026-11-22T23:59:00.000Z');
    const thisWeek = await __test.leaderboard(db, 'u1', 'solved', 'week', 20, sundayNight, store);
    addSession('u1', '2026-11-23T00:00:10.000Z', 1); // week of Monday 23 Nov
    // 90 s later, well inside the TTL of Sunday's copy, but a new week is a new key.
    const mondayMorning = new Date('2026-11-23T00:00:30.000Z');
    const nextWeek = await __test.leaderboard(db, 'u1', 'solved', 'week', 20, mondayMorning, store);
    expect(thisWeek.rows[0].value).toBe(4);
    expect(nextWeek.since).toBe('2026-11-23T00:00:00.000Z');
    expect(nextWeek.rows[0].value).toBe(1);
  });

  it('leaves supporter marks off instead of failing when that lookup errors', async () => {
    addUser('u1', { lichess_username: 'a' });
    addBlunder('u1', { times_correct: 2 });
    db.sqlite.exec('DROP TABLE supporters');
    const res = await __test.leaderboard(db, 'u1', 'solved', 'all', 20, NOW);
    expect(res.rows).toEqual([expect.objectContaining({ label: 'a', value: 2, supporter: null })]);
  });
});

describe('public leaderboard + landing stats (SQLite)', () => {
  it('ranks the rolling week, uses chess handles only and the main-category rating', async () => {
    addUser('u1', { lichess_username: 'Alpha', display_name: 'Real Name' });
    addUser('u2', { display_name: 'Secret Person' });
    addUser('u3', { chesscom_username: 'Cee', leaderboard_opt_out: 1 });
    addSession('u1', '2026-11-20T00:00:00.000Z', 4);
    addSession('u2', '2026-11-21T00:00:00.000Z', 7);
    addSession('u3', '2026-11-21T00:00:00.000Z', 70);
    addSession('u1', '2026-11-01T00:00:00.000Z', 99); // outside 7 days
    addGame('u1', '2026-11-10T00:00:00.000Z', 1500, '300+0');
    addGame('u1', '2026-11-11T00:00:00.000Z', 1510, '300+0');
    addGame('u1', '2026-11-12T00:00:00.000Z', 1800, '900+0');
    addGame('u1', '2026-11-13T00:00:00.000Z', 2000, '1/86400'); // daily: no category
    const p = await computePublicLeaderboard(db, NOW);
    expect(p.since).toBe('2026-11-15T12:00:00.000Z');
    expect(p.rows).toEqual([
      { rank: 1, label: 'Player', platform: null, rating: null, ratingCategory: null, value: 7, flair: null, supporter: null, title: null },
      { rank: 2, label: 'Alpha', platform: 'lichess', rating: 1510, ratingCategory: 'blitz', value: 4, flair: null, supporter: null, title: null },
    ]);
    expect(JSON.stringify(p)).not.toMatch(/Secret|Real Name|u1|u2|example\.com/);
  });

  it('landing stats sum times_correct and cache for 6 hours', async () => {
    addUser('u1');
    addBlunder('u1', { times_correct: 5 });
    addBlunder('u1', { times_correct: 2 });
    let calls = 0;
    const compute = async () => {
      calls += 1;
      return computeLandingStats(db, NOW);
    };
    const a = await cached(db, 'landing_stats_cache', 6 * 3600_000, compute);
    expect(a).toMatchObject({ positionsReviewed: 7, eloGained: 0 });
    addBlunder('u1', { times_correct: 100 });
    const b = await cached(db, 'landing_stats_cache', 6 * 3600_000, compute);
    expect(b.positionsReviewed).toBe(7);
    expect(calls).toBe(1);
    // Expired → recomputed.
    const c = await cached(db, 'landing_stats_cache', 6 * 3600_000, compute, new Date(Date.now() + 7 * 3600_000));
    expect(c.positionsReviewed).toBe(107);
    expect(calls).toBe(2);
  });

  const later = () => new Date(Date.now() + 7 * 3600_000);
  const callHandler = <T,>(name: string) =>
    handlers[name].handler(
      { db, env: { DB: db } as unknown as AppEnv, user: null, request: new Request('https://x'), waitUntil: () => {} },
      {},
    ) as Promise<T>;

  it('landing.stats never goes down when blunders are deleted (high-water mark)', async () => {
    addUser('u1');
    addBlunder('u1', { id: 'big', times_correct: 50 });
    addBlunder('u1', { times_correct: 3 });
    const a = await callHandler<{ positionsReviewed: number }>('landing.stats');
    expect(a.positionsReviewed).toBe(53);
    // A re-analyze / bulk delete / account deletion removes rows.
    db.sqlite.prepare(`DELETE FROM blunders WHERE id = 'big'`).run();
    db.sqlite.prepare(`UPDATE landing_stats_cache SET computed_at = '2000-01-01T00:00:00.000Z'`).run();
    const b = await callHandler<{ positionsReviewed: number }>('landing.stats');
    expect(b.positionsReviewed).toBe(53);
    // Growth past the mark still shows.
    addBlunder('u1', { times_correct: 60 });
    db.sqlite.prepare(`UPDATE landing_stats_cache SET computed_at = '2000-01-01T00:00:00.000Z'`).run();
    const c = await callHandler<{ positionsReviewed: number }>('landing.stats');
    expect(c.positionsReviewed).toBe(63);
  });

  it('serves the stale cached row when a recompute fails, and throws only with nothing cached', async () => {
    const ok = await cached(db, 'public_leaderboard_cache', 3600_000, async () => ({ rows: [1, 2, 3] }));
    expect(ok).toEqual({ rows: [1, 2, 3] });
    const failing = async (): Promise<{ rows: number[] }> => {
      throw new Error('D1_ERROR: too many SQL variables / CPU limit');
    };
    const stale = await cached(db, 'public_leaderboard_cache', 3600_000, failing, later());
    expect(stale).toEqual({ rows: [1, 2, 3] });
    await expect(cached(db, 'landing_stats_cache', 3600_000, failing)).rejects.toThrow(/D1_ERROR/);
  });

  it('recomputes a corrupt cache row instead of failing', async () => {
    db.sqlite.exec(`PRAGMA ignore_check_constraints = ON`);
    db.sqlite
      .prepare(`INSERT INTO landing_stats_cache (id, payload, computed_at) VALUES (1, 'not json', ?)`)
      .run(new Date().toISOString());
    const v = await cached(db, 'landing_stats_cache', 3600_000, async () => ({ positionsReviewed: 1, eloGained: 0, eloRule: 2, computedAt: 'x' }), new Date(), {
      merge: monotonicLandingStats,
    });
    expect(v.positionsReviewed).toBe(1);
  });

  it('monotonicLandingStats keeps the higher of each total', () => {
    expect(
      monotonicLandingStats({ positionsReviewed: 100, eloGained: 5, eloRule: 2 }, { positionsReviewed: 90, eloGained: 9, eloRule: 2, computedAt: 't' }),
    ).toEqual({ positionsReviewed: 100, eloGained: 9, eloRule: 2, computedAt: 't' });
    expect(monotonicLandingStats(null, { positionsReviewed: 1, eloGained: 2, eloRule: 2, computedAt: 't' })).toEqual({
      positionsReviewed: 1,
      eloGained: 2,
      eloRule: 2,
      computedAt: 't',
    });
  });

  it('an Elo high-water mark from an older rule gives way to the new rule at once', async () => {
    // Before the pool fix the cache held 10176 (no eloRule = rule 1).
    expect(
      monotonicLandingStats({ positionsReviewed: 17531, eloGained: 10176 }, { positionsReviewed: 17500, eloGained: 6251, eloRule: 2, computedAt: 't' }),
    ).toEqual({ positionsReviewed: 17531, eloGained: 6251, eloRule: 2, computedAt: 't' });
    expect(landingStatsCurrent({ eloGained: 10176 })).toBe(false);
    expect(landingStatsCurrent({ eloGained: 6251, eloRule: 2 })).toBe(true);

    addUser('u1');
    addBlunder('u1', { times_correct: 4 });
    db.sqlite
      .prepare(`INSERT INTO landing_stats_cache (id, payload, computed_at) VALUES (1, ?, ?)`)
      .run(JSON.stringify({ positionsReviewed: 17531, eloGained: 10176, computedAt: 'old' }), new Date().toISOString());
    // Fresh by age, but computed under the old rule: recomputed now.
    const v = await callHandler<{ positionsReviewed: number; eloGained: number; eloRule: number }>('landing.stats');
    expect(v).toMatchObject({ positionsReviewed: 17531, eloGained: 0, eloRule: 2 });
  });
});
