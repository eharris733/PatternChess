// Features 1, 5 and 12: the featured position, the full plan and the course
// lesson loaders, against the real D1 schema (node:sqlite shim).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import type { Decision } from '../rules/types';
import { localTime } from '../rules/time';
import type { EmailKind } from '../templates/types';
import { featuredLoader, timeControlLabel } from './featured';
import { lessonLoader, lessonOpenDecisionLoader, loadLessonStates } from './lesson';
import { planLoader } from './plan';
import type { CandidateFacts, LoaderRow } from './types';

// A catalog with one course production shows, one pending, one video-only.
vi.mock('../courseCatalog', () => {
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ day: i + 1, title: `Lesson ${i + 1}`, takeaway: i < 2 ? `Idea ${i + 1}.` : null }));
  const course = (slug: string, permission: string, interactive: boolean | null, topic: object) => ({
    slug,
    title: `Course ${slug}`,
    creator: { name: 'Creator', channelUrl: 'https://www.youtube.com/@creator' },
    permission,
    interactive,
    topic: { color: null, endgameType: null, ...topic },
    days: days(4),
  });
  return {
    COURSE_CATALOG: {
      freeDays: 2,
      courses: [
        course('caro', 'granted', true, { type: 'opening', keys: ['Caro-Kann Defense'], color: 'black' }),
        course('forks', 'granted', null, { type: 'motif', keys: ['missedFork', 'allowedFork'] }),
        course('rooks', 'granted', true, { type: 'phase', keys: ['endgame'], endgameType: 'rook' }),
        course('pending', 'pending', true, { type: 'motif', keys: ['missedFork'] }),
        course('videoonly', 'granted', false, { type: 'motif', keys: ['missedFork'] }),
      ],
    },
  };
});

const H = 3_600_000;
const D = 24 * H;
// Tuesday 2026-12-01 14:00 in New York.
const NOW = new Date('2026-12-01T19:00:00.000Z');
const TODAY = '2026-12-01';
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const ITALIAN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

let db: TestD1;
let n = 0;
const exec = (sql: string, ...params: unknown[]) => db.sqlite.prepare(sql).run(...(params as (string | number | null)[]));

function insert(table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  exec(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => row[c]));
}

function uid(i: number) {
  return `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`;
}

function addUser(id: string, profile: Record<string, unknown> = {}) {
  exec('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)', id, id, `${id}@x.com`, ago(60 * D), ago(60 * D));
  insert('profiles', {
    id,
    created_at: ago(60 * D),
    timezone: 'America/New_York',
    email_unsub_token: id,
    referral_code: `r${id.slice(0, 8)}`,
    ...profile,
  });
}

function addGame(userId: string, over: Record<string, unknown> = {}): string {
  const id = `g${++n}`;
  insert('games', {
    id,
    user_id: userId,
    platform: 'lichess',
    username: 'me',
    opponent: 'them',
    pgn: '1. e4',
    external_game_id: `ext${n}`,
    played_at: '2026-11-28T18:00:00.000Z',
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
    fen: `${ITALIAN.split(' ')[0]} w KQkq - ${n} 4`,
    move_number: 4,
    played_move: 'b1c3',
    eval_before: 0,
    eval_after: -900,
    eval_swing: 900,
    side_to_move: 'white',
    kind: 'tactic',
    phase: 'opening',
    next_drill_at: ago(H),
    ...over,
  });
  return id;
}

function facts(id: string, over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    id,
    timezone: 'America/New_York',
    positions_goal: 10,
    games_goal: 1,
    due_now: 0,
    ...over,
  } as CandidateFacts;
}

function row(id: string, kind: EmailKind, f: Partial<CandidateFacts> = {}, meta: Record<string, unknown> | null = null): LoaderRow {
  const decision = { kind, local: localTime(NOW, 'America/New_York'), meta } as Decision;
  return { userId: id, facts: facts(id, f), decision, kind };
}

beforeEach(async () => {
  db = await openTestD1();
  n = 0;
});
afterEach(() => db.close());

describe('featuredLoader', () => {
  it('picks the most overdue live tactic/endgame position, with SAN and game context', async () => {
    const u = uid(1);
    addUser(u);
    const g = addGame(u, { opening_name: 'Italian Game' });
    addBlunder(u, { next_drill_at: ago(2 * D), game_id: g, played_move: 'b1c3' }); // most overdue
    addBlunder(u, { next_drill_at: ago(3 * D), kind: 'opening' }); // openings excluded
    addBlunder(u, { next_drill_at: ago(4 * D), retired_at: ago(D) }); // retired excluded
    addBlunder(u, { next_drill_at: ago(-D) }); // not due
    addBlunder(u, { next_drill_at: ago(D) });
    const out = await featuredLoader.load(db, [row(u, 'daily_plan')], NOW);
    expect(out.get(u)).toEqual({
      blunderId: 'b2',
      fen: expect.stringContaining('r1bqkb1r/'),
      playedSan: 'Nc3',
      moveNumber: 4,
      sideToMove: 'white',
      gameDate: '2026-11-28',
      timeControl: 'Blitz 3+2',
      openingName: 'Italian Game',
      orientation: 'white',
    });
    expect(out.get(u)).not.toHaveProperty('bestSan');
  });

  it('skips a row whose move does not parse and falls back to the next one', async () => {
    const u = uid(1);
    addUser(u);
    addBlunder(u, { next_drill_at: ago(3 * D), played_move: 'e4' }); // SAN-ish junk, not UCI
    const b = addBlunder(u, { next_drill_at: ago(2 * D), played_move: 'g1f3' });
    const out = await featuredLoader.load(db, [row(u, 'daily_plan')], NOW);
    expect(out.get(u)?.blunderId).toBe(b);
    expect(out.get(u)?.playedSan).toBe('Nf3');
    expect(out.get(u)?.timeControl).toBeNull(); // no game
  });

  it('batches more than 90 players', async () => {
    const rows: LoaderRow[] = [];
    for (let i = 1; i <= 95; i++) {
      addUser(uid(i));
      addBlunder(uid(i));
      rows.push(row(uid(i), 'daily_plan'));
    }
    const out = await featuredLoader.load(db, rows, NOW);
    expect(out.size).toBe(95);
  });

  it('labels time controls', () => {
    expect(timeControlLabel('180+2', 'blitz')).toBe('Blitz 3+2');
    expect(timeControlLabel('600', 'rapid')).toBe('Rapid 10+0');
    expect(timeControlLabel('30+0', 'bullet')).toBe('Bullet 0.5+0');
    expect(timeControlLabel('1/259200', 'classical')).toBe('Classical');
    expect(timeControlLabel(null, null)).toBeNull();
  });
});

describe('planLoader', () => {
  it('mirrors the app plan: goals, queues and what was done today', async () => {
    const u = uid(1);
    addUser(u);
    // Opening drills: 5 live (2 due, 1 reviewed today local, 1 reviewed yesterday local), 1 retired.
    addBlunder(u, { kind: 'opening', next_drill_at: ago(H) });
    addBlunder(u, { kind: 'opening', next_drill_at: ago(D) });
    addBlunder(u, { kind: 'opening', next_drill_at: ago(-D), last_drilled_at: ago(2 * H) }); // today in NY
    addBlunder(u, { kind: 'opening', next_drill_at: ago(-D), last_drilled_at: ago(20 * H) }); // yesterday in NY
    addBlunder(u, { kind: 'opening', next_drill_at: ago(-D) });
    addBlunder(u, { kind: 'opening', retired_at: ago(D) });
    // One endgame scenario, due, played earlier today.
    const g = addGame(u);
    insert('endgame_scenarios', {
      id: 'e1',
      user_id: u,
      game_id: g,
      start_fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1',
      user_color: 'white',
      deserved_result: 'win',
      actual_result: 'draw',
      next_drill_at: ago(H),
      last_played_at: ago(H),
    });
    insert('training_sessions', { id: 's1', user_id: u, local_date: TODAY, blunders_attempted: 4 });
    insert('training_sessions', { id: 's2', user_id: u, local_date: TODAY, blunders_attempted: 3 });
    insert('training_sessions', { id: 's3', user_id: u, local_date: '2026-11-30', blunders_attempted: 9 });
    const out = await planLoader.load(db, [row(u, 'daily_plan', { due_now: 23 })], NOW);
    expect(out.get(u)).toEqual({
      order: ['train', 'openings', 'endgames', 'lesson', 'play'],
      positions: { goal: 10, due: 23, today: 7 },
      openings: { goal: 3, due: 2, today: 1 },
      // Practice endgames fill the goal when the player's own run out.
      endgames: { goal: 2, due: 1, today: 1 },
      lesson: null,
      games: { goal: 1 },
    });
    // Their own plan (0028): order, counts, and a removed goal.
    const own = await planLoader.load(
      db,
      [row(u, 'daily_plan', { daily_plan: JSON.stringify({ order: ['endgames', 'train'], endgames: 1, openings: 9 }) })],
      NOW,
    );
    expect(own.get(u)?.order).toEqual(['endgames', 'train', 'lesson']);
    expect(own.get(u)?.endgames.goal).toBe(1);
    // Consistent (casual) plans 1 opening review a day, Prodigy (obsessed) 5.
    const casual = await planLoader.load(db, [row(u, 'daily_plan', { due_now: 23, commitment_level: 'casual' })], NOW);
    expect(casual.get(u)?.openings).toEqual({ goal: 1, due: 2, today: 1 });
    const prodigy = await planLoader.load(db, [row(u, 'daily_plan', { due_now: 23, commitment_level: 'obsessed' })], NOW);
    expect(prodigy.get(u)?.openings).toEqual({ goal: 5, due: 2, today: 1 });
  });

  it('caps a lapsed supporter goal at the free maximum, keeps it for supporters', async () => {
    const [a, b] = [uid(1), uid(2)];
    addUser(a);
    addUser(b);
    insert('supporters', { user_id: b, stripe_customer_id: 'cus_b', status: 'active' });
    const out = await planLoader.load(db, [row(a, 'daily_plan', { positions_goal: 30 }), row(b, 'daily_plan', { positions_goal: 30 })], NOW);
    expect(out.get(a)?.positions.goal).toBe(20);
    expect(out.get(b)?.positions.goal).toBe(30);
    expect(out.get(a)?.openings).toEqual({ goal: 0, due: 0, today: 0 });
  });

  it("carries today's lesson from the followed course", async () => {
    const u = uid(1);
    addUser(u);
    insert('course_focus', { user_id: u, course_slug: 'caro' });
    insert('course_progress', { user_id: u, course_slug: 'caro', day: 1, local_date: '2026-11-29' });
    let out = await planLoader.load(db, [row(u, 'daily_plan')], NOW);
    expect(out.get(u)?.lesson).toEqual({ courseTitle: 'Course caro', day: 2, title: 'Lesson 2', slug: 'caro' });
    insert('course_progress', { user_id: u, course_slug: 'caro', day: 2, local_date: TODAY });
    out = await planLoader.load(db, [row(u, 'daily_plan')], NOW);
    expect(out.get(u)?.lesson).toEqual({ courseTitle: 'Course caro', day: 2, title: 'Lesson 2', slug: 'caro', doneToday: true });
  });
});

describe('course lessons', () => {
  it('next open lesson: day 1 from the start, then each day after the last, never a pending or video-only course', async () => {
    const ids = [1, 2, 3, 4, 5].map(uid);
    for (const id of ids) addUser(id);
    insert('course_focus', { user_id: ids[0], course_slug: 'caro' });
    insert('course_focus', { user_id: ids[1], course_slug: 'forks' });
    insert('course_progress', { user_id: ids[1], course_slug: 'forks', day: 1, local_date: '2026-11-29' });
    insert('course_focus', { user_id: ids[2], course_slug: 'pending' });
    insert('course_focus', { user_id: ids[3], course_slug: 'videoonly' });
    insert('course_focus', { user_id: ids[4], course_slug: 'not-in-catalog' });
    const out = await lessonOpenDecisionLoader.load(db, ids.map((id) => facts(id)), NOW);
    expect(out.get(ids[0])).toEqual({ slug: 'caro', day: 1, lastDoneLocalDate: null });
    expect(out.get(ids[1])).toEqual({ slug: 'forks', day: 2, lastDoneLocalDate: '2026-11-29' });
    expect(out.has(ids[2])).toBe(false);
    expect(out.has(ids[3])).toBe(false);
    expect(out.has(ids[4])).toBe(false);
  });

  it('a supporter day opens only for players with perks; a finished course has none', async () => {
    const [free, paid, granted, done] = [1, 2, 3, 4].map(uid);
    for (const id of [free, paid, granted, done]) {
      addUser(id);
      insert('course_focus', { user_id: id, course_slug: 'forks' });
      for (const day of [1, 2]) insert('course_progress', { user_id: id, course_slug: 'forks', day, local_date: '2026-11-2' + day });
    }
    insert('supporters', { user_id: paid, stripe_customer_id: 'cus_p', status: 'trialing' });
    insert('supporter_grants', { id: 'gr1', user_id: granted, source: 'referral', starts_at: ago(D), ends_at: ago(-30 * D) });
    for (const day of [3, 4]) insert('course_progress', { user_id: done, course_slug: 'forks', day, local_date: '2026-11-30' });
    insert('supporters', { user_id: done, stripe_customer_id: 'cus_d', status: 'active' });
    const states = await loadLessonStates(db, [free, paid, granted, done], NOW);
    expect(states.get(free)?.nextOpen).toBeNull();
    expect(states.get(paid)?.nextOpen).toBe(3);
    expect(states.get(granted)?.nextOpen).toBe(3);
    expect(states.get(done)?.nextOpen).toBeNull();
    expect(states.get(done)?.lastDoneDay).toBe(4);
  });

  it('lesson content: the decided lesson, its takeaway and the mistakes from your games', async () => {
    const [a, b, c] = [1, 2, 3].map(uid);
    for (const id of [a, b, c]) addUser(id);
    // a: Caro-Kann as Black. Two opening-phase tactics + one opening drill in Caro games as Black,
    // one as White (other colour), one in another opening.
    const caroBlack = addGame(a, { opening_family: 'Caro-Kann Defense', user_color: 'black' });
    const caroWhite = addGame(a, { opening_family: 'Caro-Kann Defense', user_color: 'white' });
    const sicilian = addGame(a, { opening_family: 'Sicilian Defense', user_color: 'black' });
    addBlunder(a, { game_id: caroBlack });
    addBlunder(a, { game_id: caroBlack, kind: 'opening' });
    addBlunder(a, { game_id: caroBlack, phase: 'middlegame', move_number: 15 }); // core < 3: widened in
    addBlunder(a, { game_id: caroBlack, phase: 'middlegame', move_number: 30 }); // too late
    addBlunder(a, { game_id: caroWhite });
    addBlunder(a, { game_id: sicilian });
    // b: forks. Motif matches only on tactics.
    addBlunder(b, { motifs: JSON.stringify(['missedFork']) });
    addBlunder(b, { motifs: JSON.stringify(['allowedFork', 'hangingPiece']) });
    addBlunder(b, { motifs: JSON.stringify(['hangingPiece']) });
    addBlunder(b, { motifs: JSON.stringify(['missedFork']), retired_at: ago(D) });
    // c: rook endgames only.
    addBlunder(c, { kind: 'endgame', phase: 'endgame', fen: '8/8/8/4k3/8/8/4P3/R3K3 w - - 0 1' });
    addBlunder(c, { kind: 'tactic', phase: 'endgame', fen: '8/8/8/4k3/8/8/r3P3/R3K3 w - - 0 1' });
    addBlunder(c, { kind: 'endgame', phase: 'endgame', fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1' }); // pawn ending
    insert('course_focus', { user_id: b, course_slug: 'forks' });
    insert('course_focus', { user_id: c, course_slug: 'rooks' });

    const out = await lessonLoader.load(
      db,
      [
        row(a, 'lesson_open', {}, { slug: 'caro', day: 2 }),
        row(b, 'daily_plan'),
        row(c, 'lesson_open', {}, { slug: 'rooks', day: 1 }),
      ],
      NOW,
    );
    expect(out.get(a)).toEqual({
      courseTitle: 'Course caro',
      creatorName: 'Creator',
      creatorUrl: 'https://www.youtube.com/@creator',
      day: 2,
      title: 'Lesson 2',
      takeaway: 'Idea 2.',
      matchingMistakes: 3,
      slug: 'caro',
      mistakesScope: 'opening',
      totalDays: 4,
    });
    expect(out.get(b)).toMatchObject({ slug: 'forks', day: 1, matchingMistakes: 2, mistakesScope: 'pattern' });
    expect(out.get(c)).toMatchObject({ slug: 'rooks', day: 1, matchingMistakes: 2, mistakesScope: 'endgames' });
  });

  it('a lesson_open meta naming a course production hides renders nothing', async () => {
    const a = uid(1);
    addUser(a);
    const out = await lessonLoader.load(db, [row(a, 'lesson_open', {}, { slug: 'pending', day: 1 })], NOW);
    expect(out.has(a)).toBe(false);
  });
});
