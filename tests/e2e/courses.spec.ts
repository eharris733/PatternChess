import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_PROFILE_ROW, rpcError, stubApp, stubRpc, stubSession, type RpcRecorder, type StubUser } from './helpers/api';

// /courses on the Cloudflare backend: the session (better-auth) and every
// RPC are stubbed by tests/e2e/helpers/api.ts, so no local D1 or Functions
// are needed. The dev server shows pending courses (import.meta.env.DEV),
// which is all of the catalog until creators agree.
//
// The lesson-drill tests don't depend on the real lessons: the free-day test
// serves Vite's module for the catalog with one day pointing at a tiny fixture
// lesson (and serves that lesson's module too); the supporter-day test returns
// a fixture lesson from courses.dayContent, the way KV serves it.

const USER: StubUser = {
  id: 'e2e-courses',
  name: 'E2E Courses',
  email: 'e2e-courses@example.com',
  emailVerified: true,
  image: null,
};

/** The lesson's progress bar, one state per move to find: ok, miss, cur, todo. */
const segments = (page: Page) =>
  page.getByTestId('session-segments').first().locator('i').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));

const today = new Date().toLocaleDateString('en-CA');
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');

const PROFILE = {
  id: USER.id,
  display_name: 'E2E Courses',
  lichess_username: 'tester',
  chesscom_username: null,
  created_at: new Date().toISOString(),
  timezone: null,
  board_theme: 'default',
  commitment_level: 'regular',
  daily_positions_goal: 10,
  daily_games_goal: 1,
  email_opt_in: true,
  app_opens: 1,
};

const FORK_FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';

function blunderRow(id: string, motifs: string[], gameId = 'g-other') {
  return {
    id,
    user_id: USER.id,
    game_id: gameId,
    fen: FORK_FEN,
    move_number: 14,
    played_move: 'Nc3',
    correct_moves: [{ uci: 'd2d4', san: 'd4', eval_cp: 30 }],
    eval_before: 30,
    eval_after: -300,
    eval_swing: 330,
    side_to_move: 'white',
    cycle_number: 0,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    last_drilled_at: null,
    next_drill_at: new Date(Date.now() - 1000).toISOString(),
    created_at: new Date().toISOString(),
    phase: 'middlegame',
    kind: 'tactic',
    motifs,
    solution_line: null,
    drill_data: null,
  };
}

type ProgressRow = { course_slug: string; day: number; local_date: string; completed_at: string };

interface CourseState {
  rec: RpcRecorder;
  progress: ProgressRow[];
  /** The place saved inside a half-done lesson. */
  places: Record<string, unknown>[];
  focus: string | null;
}

/** Games for the opening share: 8 Caro-Kann and 12 Sicilian, all as Black. */
function gameRow(i: number, family: string) {
  return {
    id: `g${i}`,
    user_id: USER.id,
    platform: 'lichess',
    external_game_id: `ext${i}`,
    pgn: '',
    played_at: new Date(Date.now() - i * 3_600_000).toISOString(),
    user_color: 'black',
    result: '0-1',
    opening_family: family,
    opening_name: family,
    eco: null,
    time_control: '600+0',
    rated: true,
    user_rating: 1500,
    analyzed_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  };
}
const GAMES = [
  ...Array.from({ length: 8 }, (_, i) => gameRow(i + 1, 'Caro-Kann Defense')),
  ...Array.from({ length: 12 }, (_, i) => gameRow(i + 9, 'Sicilian Defense')),
];

async function stub(
  page: Page,
  opts: {
    supporter?: boolean;
    progress?: ProgressRow[];
    focus?: string | null;
    games?: boolean;
    /** A built lesson served with the supporter day (KV `lessonStudy`). */
    dayLesson?: object;
  } = {},
) {
  const state = { progress: opts.progress ?? [], focus: opts.focus ?? null, places: [] } as unknown as CourseState;
  const profile = () => ({ ...DEFAULT_PROFILE_ROW, ...PROFILE });
  state.rec = await stubApp(page, {
    user: USER,
    ...(opts.games ? { games: GAMES } : {}),
    blunders: [
      blunderRow('b-fork-1', ['allowedFork']),
      blunderRow('b-fork-2', ['missedFork']),
      blunderRow('b-pin', ['allowedPin']),
      { ...blunderRow('b-caro', [], 'g1'), phase: 'opening', move_number: 6 },
    ],
    rpc: {
      'profile.get': profile,
      'profile.getOrCreate': profile,
      'profile.bumpAppOpen': () => 1,
      'supporters.mine': () =>
        opts.supporter
          ? { status: 'active', current_period_end: null, cancel_at_period_end: false, first_supported_at: new Date().toISOString() }
          : null,
      'courses.progress': () => ({ focus: state.focus, days: state.progress, places: state.places }),
      'courses.savePlace': ({ slug, ...place }) => {
        state.places = [{ course_slug: slug as string, ...place }];
        return { saved: true };
      },
      'courses.setFocus': (args) => {
        state.focus = (args.slug as string | null) ?? null;
        return { focus: state.focus };
      },
      'courses.completeDay': (args) => {
        state.places = [];
        state.progress.push({
          course_slug: args.slug,
          day: args.day,
          local_date: args.localDate,
          completed_at: new Date().toISOString(),
        });
        return state.progress.filter((r) => r.course_slug === args.slug);
      },
      'courses.dayContent': () =>
        opts.supporter
          ? {
              youtubeId: 'FGx28GrVrY8',
              start: 659,
              end: 1128,
              takeaway: 'Supporter takeaway.',
              lesson: opts.dayLesson ? 'avoid-knight-forks-d3' : null,
              lessonStudy: opts.dayLesson ?? null,
            }
          : rpcError(403, 'This lesson is for supporters', 'supporters_only'),
      // The server's aggregate, not the seeded rows' (those carry no solution line).
      'stats.motifCounts': () => ({ counts: { allowedFork: 12, missedFork: 2, defensiveMistake: 6 }, tagged: 20, untagged: 0, total: 20 }),
    },
  });
  return state;
}

// A built course-day lesson (its file must exist for the lazy loader); the
// test serves TINY_LESSON in its place.
const LESSON_SLUG = 'king-and-pawn-endgames-d1';

/** A one-move lesson: an intro beat, 1.e4 for the learner, then ...e5 ends it. */
const TINY_LESSON = {
  slug: LESSON_SLUG,
  studyId: 'yt-fixture',
  title: 'Fixture lesson',
  category: 'openings',
  openingFamilies: [],
  color: 'white',
  level: 'beginner',
  author: 'Fixture',
  authorUrl: 'https://www.youtube.com/@fixture',
  studyUrl: 'https://www.youtube.com/watch?v=FGx28GrVrY8',
  description: '',
  permissionNote: '',
  // Built from the day's own video, so the day's clip plays alongside.
  source: {
    kind: 'youtube',
    url: 'https://www.youtube.com/watch?v=Jiz7KLKjLas',
    channel: 'Hanging Pawns',
    channelUrl: 'https://www.youtube.com/@HangingPawns',
    title: 'Caro-Kann Defense',
  },
  chapters: [{ id: 'c1', name: 'Take the centre' }],
  chapterData: [
    {
      id: 'c1',
      name: 'Take the centre',
      url: '',
      annotator: null,
      orientation: 'white',
      startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      intro: 'Start by taking the centre.',
      introTs: 12,
      gamebook: false,
      moves: [
        {
          id: 'n0',
          san: 'e4',
          uci: 'e2e4',
          fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          children: [
            {
              id: 'n1',
              san: 'e5',
              uci: 'e7e5',
              fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
              children: [],
            },
          ],
        },
      ],
    },
  ],
};

/**
 * A supporter-day lesson with an opponent sideline: main line 1.e4 e5; the
 * sideline 1...c5 is its own line, answered by 2.Nf3.
 */
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SUPPORTER_LESSON = {
  ...TINY_LESSON,
  slug: 'avoid-knight-forks-d3',
  source: { ...TINY_LESSON.source, url: 'https://www.youtube.com/watch?v=FGx28GrVrY8' },
  chapters: [{ id: 'c1', name: 'Meet the Sicilian' }],
  chapterData: [
    {
      id: 'c1',
      name: 'Meet the Sicilian',
      url: '',
      annotator: null,
      orientation: 'white',
      startFen: START,
      gamebook: false,
      moves: [
        {
          id: 'n0',
          san: 'e4',
          uci: 'e2e4',
          fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          children: [
            { id: 'n1', san: 'e5', uci: 'e7e5', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', children: [] },
            {
              id: 'n2',
              san: 'c5',
              uci: 'c7c5',
              fen: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
              comment: 'If Black plays the Sicilian instead, develop.',
              ts: 700,
              children: [
                {
                  id: 'n3',
                  san: 'Nf3',
                  uci: 'g1f3',
                  fen: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
                  children: [],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** Serve the catalog with `slug`'s free days pointing at the fixture lesson, and the lesson itself. */
async function withLessonDay(page: Page, slug: string, lesson: object = TINY_LESSON) {
  const catalog = JSON.parse(readFileSync('src/generated/courses-catalog.json', 'utf8'));
  const course = catalog.courses.find((c: { slug: string }) => c.slug === slug);
  for (const day of course.days) if (!day.locked) day.lesson = LESSON_SLUG;
  await page.route(/\/src\/generated\/courses-catalog\.json/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify(catalog)};` }),
  );
  await page.route(new RegExp(`/src/generated/course-lessons/${LESSON_SLUG}\\.json`), (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify(lesson)};` }),
  );
}

async function dragMove(page: Page, from: { file: number; rank: number }, to: { file: number; rank: number }) {
  const board = page.locator('cg-board');
  // The board is redrawn when it changes size (the video opening or closing).
  let box: Awaited<ReturnType<typeof board.boundingBox>> = null;
  await expect(async () => {
    await board.scrollIntoViewIfNeeded({ timeout: 1000 });
    box = await board.boundingBox();
    // Longer than the board's second, settling redraw.
    await page.waitForTimeout(300);
    expect(box).not.toBeNull();
    expect(await board.boundingBox()).toEqual(box);
  }).toPass();
  const { x, y, width } = box!;
  const sq = width / 8;
  const fromPx = { x: x + sq * from.file + sq / 2, y: y + sq * (8 - from.rank) + sq / 2 };
  const toPx = { x: x + sq * to.file + sq / 2, y: y + sq * (8 - to.rank) + sq / 2 };
  await page.mouse.move(fromPx.x, fromPx.y);
  await page.mouse.down();
  await page.mouse.move(toPx.x, toPx.y, { steps: 8 });
  await page.mouse.up();
}

test.describe('courses', () => {
  test('recommends from your games with the share of games, and shows the sidebar entry', async ({ page }) => {
    await stub(page, { games: true });
    await page.goto('/courses');
    await expect(page.getByTestId('courses-page')).toBeVisible();
    const recs = page.getByTestId('course-recommendations');
    await expect(recs.locator('[data-testid=course-card][data-slug=caro-kann-foundations]')).toContainText(
      'You play the Caro-Kann Defense in 40% of your games as Black.',
    );
    // A course with any video-only day stays hidden, however well it matches.
    await expect(page.locator('[data-testid=course-card][data-slug=sicilian-essentials]')).toHaveCount(0);
    await expect(recs.locator('[data-testid=course-card][data-slug=avoid-knight-forks]')).toContainText(
      '14 of your blunders (70%) are tagged "Allowed fork" or "Missed fork".',
    );
    await expect(page.getByRole('link', { name: 'Courses', exact: true })).toBeVisible();
  });

  test('every course card has its first video as a thumbnail, with what you will do on it', async ({ page }) => {
    // YouTube's stills are served with CORP cross-origin + CORS, which COEP
    // require-corp needs; the stub answers the same way (no network). One
    // video has no `sddefault` still, so its card falls back to `hqdefault`.
    const still = readFileSync('public/social-card-og.png');
    await page.route('https://i.ytimg.com/**', (route) => {
      const url = route.request().url();
      const headers = { 'cross-origin-resource-policy': 'cross-origin', 'access-control-allow-origin': '*' };
      if (url.includes('/FGx28GrVrY8/sddefault')) return route.fulfill({ status: 404, headers, body: '' });
      return route.fulfill({ status: 200, contentType: 'image/png', headers, body: still });
    });
    await stub(page);
    await page.goto('/courses');
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);

    const cards = page.locator('section:has(h2:text("Tactics")) [data-testid=course-card]');
    const forks = cards.and(page.locator('[data-slug=avoid-knight-forks]'));
    const thumb = forks.getByTestId('course-thumb');
    await thumb.scrollIntoViewIfNeeded();
    await expect(thumb).toContainText('Tactics');
    await expect(thumb).toContainText('3 lessons');
    await expect(thumb.getByRole('heading', { name: 'Avoid Knight Forks' })).toBeVisible();
    await expect(thumb).toContainText('Remote Chess Academy');
    const img = thumb.locator('img');
    await expect(img).toHaveAttribute('src', 'https://i.ytimg.com/vi/FGx28GrVrY8/hqdefault.jpg');
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);

    const caro = page.locator('section:has(h2:text("Openings")) [data-slug=caro-kann-foundations] [data-testid=course-thumb]');
    await caro.scrollIntoViewIfNeeded();
    await expect(caro).toContainText('Opening · Black');
    await expect(caro.locator('img')).toHaveAttribute('src', 'https://i.ytimg.com/vi/Jiz7KLKjLas/sddefault.jpg');

    // Every card in the catalog gets one.
    const all = page.locator('[data-testid=course-card]');
    await expect(all.first()).toBeVisible();
    expect(await page.locator('[data-testid=course-card] [data-testid=course-thumb] img').count()).toBe(await all.count());
  });

  test('a lesson day: play the lesson with the clip, then the next lesson; a finished day stays on the board', async ({ page }) => {
    // Built from the day's own video, so the day's clip plays alongside.
    await withLessonDay(page, 'avoid-knight-forks', {
      ...TINY_LESSON,
      source: { ...TINY_LESSON.source, url: 'https://www.youtube.com/watch?v=FGx28GrVrY8' },
    });
    const state = await stub(page);
    await page.goto('/courses/avoid-knight-forks');
    await expect(page).toHaveURL(/\/courses\/avoid-knight-forks\/1$/);
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
    await expect(page.getByTestId('course-complete')).toHaveCount(0);
    // The video is closed until you open it.
    await expect(page.getByTestId('course-video')).toHaveCount(0);
    await page.getByTestId('lesson-video-toggle').click();
    const frame = page.getByTestId('course-video').locator('iframe');
    await expect(frame).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/FGx28GrVrY8\?.*end=378/);
    await expect(frame).toHaveAttribute('credentialless', '');
    await expect(page.getByTestId('course-credit').getByRole('link').first()).toHaveAttribute('href', /youtube\.com\/@GMIgorSmirnov/);
    // The creator's channel is one tap away, beside the board.
    await expect(page.getByTestId('lesson-subscribe')).toHaveAttribute('href', /@GMIgorSmirnov\?sub_confirmation=1$/);
    await page.getByTestId('lesson-video-close').click();
    // The day is the lesson: no drill of your own games here (that's Openings / Blunders).
    await expect(page.getByTestId('course-drill')).toHaveCount(0);

    await dragMove(page, { file: 4, rank: 2 }, { file: 4, rank: 4 });
    // The lesson counts at its last move, before any button.
    await expect.poll(() => state.rec.callsTo('courses.completeDay').length).toBe(1);
    await expect(page.getByTestId('course-day-done')).toHaveCount(0);
    await page.getByTestId('course-next').click();
    await expect(page.getByTestId('course-day-done')).toContainText('Day 1 of');
    expect(state.rec.callsTo('courses.completeDay')).toHaveLength(1);
    const done = state.rec.callsTo('courses.completeDay')[0];
    expect(done?.args).toEqual({ slug: 'avoid-knight-forks', day: 1, localDate: today });
    // Starting the lesson put the course in the daily plan, once, with no question.
    expect(state.rec.callsTo('courses.setFocus').map((c) => c.args)).toEqual([{ slug: 'avoid-knight-forks' }]);
    expect(state.focus).toBe('avoid-knight-forks');
    await expect(page.getByTestId('course-plan-ask')).toHaveCount(0);

    // No waiting for tomorrow: day 2 is open right away.
    await expect(page.getByTestId('course-day-link').nth(1)).toHaveAttribute('data-status', 'open');
    await expect(page.getByTestId('course-next-lesson')).toContainText('Next, day 2: Tip 4 and a very common fork');
    expect(state.rec.callsTo('blunders.byIds')).toHaveLength(0);

    await page.getByRole('link', { name: 'Next lesson' }).click();
    await expect(page).toHaveURL(/\/courses\/avoid-knight-forks\/2$/);
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
  });

  test('a finished day stays on the board, with the next lesson under it', async ({ page }) => {
    await withLessonDay(page, 'avoid-knight-forks');
    await stub(page, {
      progress: [{ course_slug: 'avoid-knight-forks', day: 1, local_date: daysAgo(1), completed_at: new Date().toISOString() }],
    });
    await page.goto('/courses/avoid-knight-forks/1');
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
    await expect(page.locator('cg-board')).toBeVisible();
    await expect(page.getByTestId('course-day-done')).toHaveCount(0);
    await expect(page.getByTestId('course-next-lesson')).toContainText('Next, day 2: Tip 4 and a very common fork');
    await page.getByRole('link', { name: 'Next lesson' }).click();
    await expect(page).toHaveURL(/\/courses\/avoid-knight-forks\/2$/);
  });

  test('a wrong move stays on the board: the creator quote, the refutation, then Try again', async ({ page }) => {
    // 1.g4?? is marked, quoted, and the author wrote its refutation: 1...e5 2.f3 Qh4#.
    const g4 = {
      id: 'n2',
      san: 'g4',
      uci: 'g2g4',
      fen: 'rnbqkbnr/pppppppp/8/8/6P1/8/PPPPPP1P/RNBQKBNR b KQkq - 0 1',
      nags: [4],
      comment: 'Never weaken your king like this.',
      ts: 20,
      children: [
        {
          id: 'n3',
          san: 'e5',
          uci: 'e7e5',
          fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/8/PPPPPP1P/RNBQKBNR w KQkq - 0 2',
          children: [
            {
              id: 'n4',
              san: 'f3',
              uci: 'f2f3',
              fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
              children: [
                { id: 'n5', san: 'Qh4#', uci: 'd8h4', fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', children: [] },
              ],
            },
          ],
        },
      ],
    };
    const chapter = TINY_LESSON.chapterData[0];
    await withLessonDay(page, 'caro-kann-foundations', {
      ...TINY_LESSON,
      source: { ...TINY_LESSON.source, speaker: 'Hanging Pawns' },
      chapterData: [{ ...chapter, moves: [...chapter.moves, g4] }],
    });
    await stub(page, { games: true });
    await page.goto('/courses/caro-kann-foundations/1');
    // The intro is a quote of the creator, with their name and the moment.
    await expect(page.getByTestId('course-quote')).toContainText('Start by taking the centre.');
    await expect(page.getByTestId('course-speaker')).toHaveText('Hanging Pawns');

    await dragMove(page, { file: 6, rank: 2 }, { file: 6, rank: 4 });
    await expect(page.getByTestId('course-status')).toHaveText(
      "Hanging Pawns covers g4 in the video and doesn't recommend it. Try again.",
    );
    await expect(page.getByTestId('course-quote')).toContainText('Never weaken your king like this.');
    await expect(page.getByTestId('course-watch')).toContainText('0:20');
    await expect(page.getByTestId('course-refutation-text')).toHaveText('Black mates.');
    await expect.poll(() => segments(page)).toEqual(['miss']);
    // The line is labelled on the board (audit 3.12).
    await expect(page.getByTestId('lesson-refutation-cover')).toContainText('Watch the refutation');
    await expect(page.getByTestId('lesson-refutation-cover')).toContainText(/Try again \(Space\)|Tap to try again/);

    // The refutation plays, then the position resets by itself: no button.
    const board = page.getByTestId('lesson-board');
    await expect(board).toHaveAttribute('data-your-move', 'true', { timeout: 8000 });
    // The sentence stays up for the retry (audit 4.5).
    await expect(page.getByTestId('course-refutation-text')).toHaveText('Black mates.');

    // Two more misses: the third says so, then the answer shows and plays.
    await dragMove(page, { file: 6, rank: 2 }, { file: 6, rank: 4 });
    await expect(board).not.toHaveAttribute('data-your-move', 'true');
    // One tap on the board skips the line and retries at once.
    await page.getByTestId('lesson-refutation-cover').click();
    await expect(board).toHaveAttribute('data-your-move', 'true', { timeout: 1500 });
    await dragMove(page, { file: 6, rank: 2 }, { file: 6, rank: 4 });
    await expect(page.getByTestId('course-status')).toHaveText("Hanging Pawns covers g4 in the video and doesn't recommend it.");
    await expect(page.getByTestId('course-status')).toHaveText('The move is e4.', { timeout: 8000 });
    await expect(page.getByTestId('lesson-hint')).toHaveCount(0);
    // The move plays by itself and counts as missed.
    await expect(page.getByTestId('course-next')).toContainText('Finish the lesson', { timeout: 5000 });
    expect(await segments(page)).toEqual(['miss']);
    await expect(page.getByTestId('lesson-replay-missed')).toHaveText('Replay the 1 you missed');
  });

  for (const [width, height, locale] of [
    [1280, 800, 'en'],
    [1280, 495, 'en'],
    [1440, 900, 'es'],
    [390, 664, 'en'],
    [390, 664, 'pt'],
  ] as const) {
    test(`a finished chapter with a miss fits its panel, then the done card (${width}x${height}, ${locale})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((l) => localStorage.setItem('pc:locale', l), locale);
      await withLessonDay(page, 'caro-kann-foundations');
      await stub(page, { games: true });
      await page.goto('/courses/caro-kann-foundations/1');
      // Two hints show the move and count it as missed.
      await page.getByTestId('lesson-hint').click();
      await page.getByTestId('lesson-hint').click();
      await dragMove(page, { file: 4, rank: 2 }, { file: 4, rank: 4 });
      await expect(page.getByTestId('lesson-replay-missed')).toBeVisible();
      // On phones the panel's rows sit straight on the page (no box of its own).
      const panel = (await page.getByTestId('lesson-panel').boundingBox()) ?? { x: 0, width };
      for (const id of ['course-next', 'lesson-replay-missed', 'course-status']) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.x, id).toBeGreaterThanOrEqual(panel.x);
        expect(box.x + box.width, id).toBeLessThanOrEqual(panel.x + panel.width);
        expect(box.y + box.height, id).toBeLessThanOrEqual(height);
      }
      // "Chapter 1 done" stays on one line.
      expect((await page.getByTestId('course-status').boundingBox())!.height).toBeLessThan(36);
      await page.getByTestId('course-next').click();
      const done = page.getByTestId('course-day-done');
      await expect(done.getByTestId('course-day-title')).toBeVisible();
      await expect(page.getByTestId('course-day-title')).toHaveCount(1);
      await expect(done.getByTestId('course-replay')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  test('a day with a lesson PGN: play the lesson drill, then the takeaway and the next lesson', async ({ page }) => {
    await withLessonDay(page, 'caro-kann-foundations');
    const state = await stub(page, { games: true });
    await page.goto('/courses/caro-kann-foundations/1');
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
    await expect(page.getByTestId('course-message')).toContainText('Start by taking the centre.');
    // The note links to its moment, which opens the day's clip.
    await expect(page.getByTestId('course-watch')).toContainText('0:12');
    await page.getByTestId('course-watch').click();
    await expect(page.getByTestId('course-video').locator('iframe')).toHaveAttribute('src', /embed\/Jiz7KLKjLas\?.*end=811/);
    await page.getByTestId('lesson-video-close').click();

    await expect(page.getByTestId('course-status')).toHaveText('White to play');
    await dragMove(page, { file: 4, rank: 2 }, { file: 4, rank: 4 });
    await expect(page.getByTestId('course-next')).toContainText('Finish the lesson');
    await page.getByTestId('course-next').click();

    await expect.poll(() => state.rec.callsTo('courses.completeDay')[0]?.args).toEqual({
      slug: 'caro-kann-foundations',
      day: 1,
      localDate: today,
    });
    await expect(page.getByTestId('course-day-done')).toContainText('Day 1 of');
    await expect(page.getByTestId('course-takeaway')).toBeVisible();
    await expect(page.getByTestId('course-drill')).toHaveCount(0);
    await page.getByRole('link', { name: 'Next lesson' }).click();
    await expect(page).toHaveURL(/\/courses\/caro-kann-foundations\/2$/);
  });

  test("the plan's lesson step comes after the training steps and never waits for tomorrow", async ({ page }) => {
    const state = await stub(page, {
      focus: 'avoid-knight-forks',
      progress: [{ course_slug: 'avoid-knight-forks', day: 1, local_date: today, completed_at: new Date().toISOString() }],
    });
    await page.goto('/dashboard');
    const plan = page.getByTestId('daily-plan');
    const lesson = plan.getByTestId('plan-step-lesson');
    await expect(lesson).toHaveAttribute('data-state', 'done');
    await expect(lesson).toContainText('Avoid Knight Forks: done for today');
    // Blunders first; the lesson sits after the training steps, before Play.
    const order = await plan.locator('[data-plan-step]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(order[0]).toBe('plan-step-train');
    expect(order.indexOf('plan-step-lesson')).toBeGreaterThan(order.indexOf('plan-step-endgames'));
    await page.getByTestId('plan-step-lesson-open').click();
    await expect(page).toHaveURL(/\/courses\/avoid-knight-forks\/2$/);
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
    expect(state.rec.callsTo('courses.progress').length).toBeGreaterThan(0);
  });

  test('Today can take the course out of the plan', async ({ page }) => {
    const state = await stub(page, { focus: 'avoid-knight-forks' });
    await page.goto('/dashboard');
    await expect(page.getByTestId('plan-step-lesson')).toBeVisible();
    // A small x on the lesson's own row.
    const remove = page.getByTestId('plan-step-lesson').getByTestId('plan-remove-course');
    await expect(remove).toHaveAccessibleName('Remove from plan');
    await remove.click();
    await expect.poll(() => state.focus).toBeNull();
    await expect(page.getByTestId('plan-step-lesson')).toHaveCount(0);
    await expect(page.getByTestId('plan-remove-course')).toHaveCount(0);
  });

  test('the first move of a lesson adds its course to the plan; taking it out keeps it out', async ({ page }) => {
    await withLessonDay(page, 'avoid-knight-forks');
    const state = await stub(page, { focus: 'caro-kann-foundations' });
    await page.goto('/courses/avoid-knight-forks/1');
    const strip = page.getByTestId('course-strip');
    await expect(strip.getByTestId('course-plan-row')).toContainText('Not in your daily plan');
    // The lesson list stays folded under the board until asked for.
    await expect(strip.getByTestId('course-day-link')).toHaveCount(0);
    await strip.getByTestId('course-lessons-toggle').click();
    await expect(strip.getByTestId('course-day-link').first()).toBeVisible();
    await dragMove(page, { file: 4, rank: 2 }, { file: 4, rank: 4 });
    // The course you're playing replaces the one that was in the plan.
    await expect.poll(() => state.focus).toBe('avoid-knight-forks');
    await expect(page.getByTestId('course-strip').getByTestId('course-plan-row')).toContainText('In your daily plan');
    await page.getByTestId('course-unfocus').click();
    await expect.poll(() => state.focus).toBeNull();
    // Taken out by hand: the next lesson leaves the plan alone.
    await page.reload();
    await dragMove(page, { file: 4, rank: 2 }, { file: 4, rank: 4 });
    await expect(page.getByTestId('course-next')).toBeVisible();
    expect(state.focus).toBeNull();
    expect(state.rec.callsTo('courses.setFocus')).toHaveLength(2);
    // Adding it back by hand works, and forgets the removal.
    await page.getByTestId('course-focus-button').click();
    await expect.poll(() => state.focus).toBe('avoid-knight-forks');
  });

  test('leaving halfway keeps your place: the plan shows it and the lesson opens there', async ({ page }) => {
    await withLessonDay(page, 'caro-kann-foundations', PLAY_LESSON);
    const state = await stub(page, { focus: 'caro-kann-foundations' });
    await page.goto('/courses/caro-kann-foundations/1');
    await expect(page.getByTestId('lesson-board')).toHaveAttribute('data-your-move', 'true', { timeout: 20_000 });
    await dragMove(page, { file: 3, rank: 1 }, { file: 0, rank: 4 });
    await expect(page.getByTestId('course-quote')).toContainText('Black steps up.');
    // Gone right away, by a link inside the app.
    await page.getByTestId('lesson-back').click();
    await expect.poll(() => state.rec.callsTo('courses.savePlace').at(-1)?.args).toEqual({
      slug: 'caro-kann-foundations',
      day: 1,
      chapter: 0,
      moves: 1,
      found: 1,
      total: 2,
      videoAt: null,
    });
    await page.goto('/dashboard');
    await expect(page.getByTestId('plan-lesson-moves')).toHaveText('1 of 2 moves');
    await page.getByTestId('plan-step-lesson-open').click();
    await expect.poll(() => segments(page), { timeout: 20_000 }).toEqual(['ok', 'cur']);
    await expect(page.getByTestId('course-quote')).toContainText('Black steps up.');
    await dragMove(page, { file: 0, rank: 4 }, { file: 0, rank: 8 });
    await expect.poll(() => state.rec.callsTo('courses.completeDay').length).toBe(1);
    // Done at the last move: the plan ticks it without pressing Finish.
    await page.goto('/dashboard');
    await expect(page.getByTestId('plan-step-lesson')).toHaveAttribute('data-state', 'done');
  });

  test('an open lesson shows as a to-do step', async ({ page }) => {
    await stub(page, { focus: 'avoid-knight-forks' });
    await page.goto('/dashboard');
    const lesson = page.getByTestId('plan-step-lesson');
    await expect(lesson).toHaveAttribute('data-state', 'open');
    await expect(lesson).toContainText('Avoid Knight Forks · Day 1: Tips 1 to 3');
    await page.getByTestId('plan-step-lesson-open').click();
    await expect(page).toHaveURL(/\/courses\/avoid-knight-forks\/1$/);
  });

  test('day 3 is gated for free players and never fetched', async ({ page }) => {
    const state = await stub(page, {
      progress: [
        { course_slug: 'avoid-knight-forks', day: 1, local_date: daysAgo(3), completed_at: new Date().toISOString() },
        { course_slug: 'avoid-knight-forks', day: 2, local_date: daysAgo(1), completed_at: new Date().toISOString() },
      ],
    });
    await page.goto('/courses/avoid-knight-forks');
    await expect(page).toHaveURL(/\/3$/);
    await expect(page.getByTestId('course-supporter-gate')).toContainText('Day 3 onward is for Barons');
    await expect(page.getByTestId('course-video')).toHaveCount(0);
    await expect(page.getByTestId('course-drill')).toHaveCount(0);
    expect(state.rec.callsTo('courses.dayContent')).toHaveLength(0);
  });

  test('supporters get day 3 from the server', async ({ page }) => {
    const state = await stub(page, {
      supporter: true,
      progress: [
        { course_slug: 'avoid-knight-forks', day: 1, local_date: daysAgo(3), completed_at: new Date().toISOString() },
        { course_slug: 'avoid-knight-forks', day: 2, local_date: daysAgo(1), completed_at: new Date().toISOString() },
      ],
    });
    await page.goto('/courses/avoid-knight-forks/3');
    await expect(page.getByTestId('course-video').locator('iframe')).toHaveAttribute('src', /start=659&end=1128/);
    await expect(page.getByTestId('course-takeaway')).toContainText('Supporter takeaway.');
    expect(state.rec.callsTo('courses.dayContent')[0]?.args).toEqual({ slug: 'avoid-knight-forks', day: 3 });
  });

  test("a supporter day's lesson comes with the day, and its opponent sidelines are lines to train", async ({ page }) => {
    const state = await stub(page, {
      supporter: true,
      dayLesson: SUPPORTER_LESSON,
      progress: [
        { course_slug: 'avoid-knight-forks', day: 1, local_date: daysAgo(3), completed_at: new Date().toISOString() },
        { course_slug: 'avoid-knight-forks', day: 2, local_date: daysAgo(1), completed_at: new Date().toISOString() },
      ],
    });
    await page.goto('/courses/avoid-knight-forks/3');
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
    await expect(page.getByTestId('course-line-label')).toContainText('Line 1 of 2');
    await expect(page.getByTestId('course-status')).toHaveText('White to play');
    await dragMove(page, { file: 4, rank: 2 }, { file: 4, rank: 4 });
    // Main line done: the sideline is next, not the finish.
    await expect(page.getByTestId('course-next')).toContainText('Next line');
    await page.getByTestId('course-next').click();
    await expect(page.getByTestId('course-line-label')).toContainText('Line 2 of 2');
    await expect(page.getByTestId('course-branch')).toHaveText('Instead: 1...c5');
    await expect(page.getByTestId('course-message')).toContainText('If Black plays the Sicilian instead, develop.');
    await expect(page.getByTestId('course-watch')).toContainText('11:40');
    await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 });
    await expect(page.getByTestId('course-next')).toContainText('Finish the lesson');
    await page.getByTestId('course-next').click();
    await expect.poll(() => state.rec.callsTo('courses.completeDay')[0]?.args.day).toBe(3);
  });
});

/**
 * A two-decision lesson for the player spec. White to move with K+Q against
 * K+R: 1.Qa4+ (the creator's other line 1.Qh5+ is fine too) Ke7, with a
 * note, then 2.Qxa8. Off the tree, 1.Qd8+?? just hangs the queen.
 */
const PLAY_START = 'r3k3/8/8/8/8/8/8/3QK3 w - - 0 1';
const PLAY_LESSON = {
  ...TINY_LESSON,
  // Its own video (not the day's clip), from the intro's moment.
  source: { ...TINY_LESSON.source, url: 'https://www.youtube.com/watch?v=PlayLesson1', speaker: 'Hanging Pawns' },
  chapters: [{ id: 'c1', name: 'Win the rook' }],
  chapterData: [
    {
      id: 'c1',
      name: 'Win the rook',
      url: '',
      annotator: null,
      orientation: 'white',
      startFen: PLAY_START,
      intro: 'The rook on a8 is loose.',
      introTs: 12,
      gamebook: false,
      moves: [
        {
          id: 'm0',
          san: 'Qa4+',
          uci: 'd1a4',
          fen: 'r3k3/8/8/8/Q7/8/8/4K3 b - - 1 1',
          children: [
            {
              id: 'm1',
              san: 'Ke7',
              uci: 'e8e7',
              fen: 'r7/4k3/8/8/Q7/8/8/4K3 w - - 2 2',
              comment: 'Black steps up.',
              ts: 30,
              children: [{ id: 'm2', san: 'Qxa8', uci: 'a4a8', fen: 'Q7/4k3/8/8/8/8/8/4K3 b - - 0 2', children: [] }],
            },
          ],
        },
        {
          id: 'm3',
          san: 'Qh5+',
          uci: 'd1h5',
          fen: 'r3k3/8/8/7Q/8/8/8/4K3 b - - 1 1',
          comment: 'Also fine.',
          ts: 40,
          children: [],
        },
      ],
    },
  ],
};

/** A stand-in YouTube player: answers the IFrame API handshake and logs commands in `window.cmds`. */
const FAKE_YOUTUBE = `<!doctype html><html><body style="margin:0;background:#111;color:#eee;font:14px sans-serif">video
<script>
window.cmds = [];
let t = 0;
const send = (d) => parent.postMessage(JSON.stringify(d), '*');
addEventListener('message', (e) => {
  let d; try { d = JSON.parse(e.data); } catch { return; }
  if (d.event === 'listening') send({ event: 'onReady', info: null });
  if (d.event !== 'command') return;
  window.cmds.push([d.func, d.args]);
  if (d.func === 'seekTo') { t = d.args[0]; send({ event: 'infoDelivery', info: { currentTime: t, duration: 600 } }); }
  // Playing jumps 20 seconds on: past the next moment, so the player should pause.
  if (d.func === 'playVideo') { t += 20; send({ event: 'infoDelivery', info: { currentTime: t, playerState: 1 } }); }
  if (d.func === 'pauseVideo') send({ event: 'infoDelivery', info: { currentTime: t, playerState: 2 } });
});
</script></body></html>`;

test('a lesson chapter: note, wrong move, hints, the move tree and the video', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: FAKE_YOUTUBE }));
  await withLessonDay(page, 'caro-kann-foundations', PLAY_LESSON);
  await stub(page, { games: true });
  await page.goto('/courses/caro-kann-foundations/1');
  const status = page.getByTestId('course-status');
  const board = page.getByTestId('lesson-board');
  const tree = page.getByTestId('move-tree');
  const hole = page.getByTestId('lesson-move-hole');

  // The header row: back to the course and one chapter control, folded away.
  await expect(page.getByTestId('lesson-chapter-title')).toHaveText('Win the rook');
  await expect(page.getByTestId('course-chapter-label')).toHaveCount(0);
  await expect(page.getByTestId('lesson-back')).toHaveAttribute('href', '/courses');
  await expect(page.getByTestId('lesson-chapter-menu')).toHaveCount(0);
  await page.getByTestId('lesson-chapters-toggle').click();
  await expect(page.getByTestId('lesson-chapter-menu')).toContainText('Win the rook');
  await expect(page.getByTestId('lesson-restart')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('lesson-chapter-menu')).toHaveCount(0);
  // A note: the creator's quote, beside a board that is already yours.
  await expect(page.getByTestId('course-quote')).toContainText('The rook on a8 is loose.');
  await expect(page.getByTestId('course-speaker')).toHaveText('Hanging Pawns');
  await expect(board).toHaveAttribute('data-your-move', 'true');
  expect(await segments(page)).toEqual(['cur', 'todo']);

  // The time opens the video and plays it from that moment.
  await expect(page.getByTestId('course-video')).toHaveCount(0);
  await expect(page.getByTestId('lesson-video-toggle')).toContainText('Watch the video');
  await expect(page.getByTestId('lesson-video-toggle')).toContainText('From 0:12, with Hanging Pawns');
  await page.getByTestId('course-watch').click();
  await expect(page.getByTestId('lesson-video-toggle')).toHaveCount(0);
  const frame = page.getByTestId('course-video').locator('iframe');
  await expect(frame).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/PlayLesson1\?/);
  await expect(frame).toHaveAttribute('credentialless', '');
  const cmds = async () => {
    const f = page.frames().find((fr) => fr.url().includes('PlayLesson1'));
    return f ? ((await f.evaluate(() => (window as unknown as { cmds: unknown[] }).cmds)) as Array<[string, unknown[]]>) : [];
  };
  await expect.poll(async () => (await cmds()).map(([f, a]) => `${f}:${a.join(',')}`)).toContain('seekTo:12,true');
  expect((await cmds()).at(-1)?.[0]).toBe('playVideo');
  // A marker per moment on the timeline (the intro, the two notes).
  await expect(page.getByTestId('lesson-video-mark')).toHaveCount(3);
  // The timeline can be dragged, and one tap goes back to the moment the board is at.
  await page.getByTestId('lesson-video-slider').press('ArrowRight');
  await expect.poll(async () => (await cmds()).filter(([f]) => f === 'seekTo').length).toBe(2);
  await page.getByTestId('lesson-video-moment').click();
  await expect.poll(async () => (await cmds()).filter(([f]) => f === 'seekTo').at(-1)).toEqual(['seekTo', [12, true]]);
  // Open, the clip is big: it takes the panel, which widens beside a smaller board.
  const videoBox = (await page.getByTestId('course-video').boundingBox())!;
  const boardBox = (await board.boundingBox())!;
  expect(videoBox.width).toBeGreaterThan(boardBox.width);
  await page.getByTestId('lesson-video-close').click();
  await expect(page.getByTestId('course-video')).toHaveCount(0);
  await expect(page.getByTestId('lesson-video-toggle')).toBeVisible();

  await expect(status).toHaveText('White to play');
  await expect(board).toHaveAttribute('data-your-move', 'true');
  // The moves are folded away until asked for.
  await expect(tree).toHaveCount(0);
  await page.getByTestId('lesson-moves-toggle').click();
  await expect(hole).toHaveText('1.?');

  // A wrong move shows on the board, then the position resets by itself.
  await dragMove(page, { file: 3, rank: 1 }, { file: 3, rank: 8 });
  await expect(status).toHaveText('Not this one. Try again.', { timeout: 20_000 });
  await expect.poll(() => segments(page)).toEqual(['miss', 'todo']);
  await expect(board).toHaveAttribute('data-your-move', 'true', { timeout: 10_000 });
  await expect(status).toHaveText('Not this one. Try again.');

  // Found: the hole becomes the move, and the creator's other line shows under it.
  await expect(tree.getByText('1.Qh5+')).toHaveCount(0);
  await dragMove(page, { file: 3, rank: 1 }, { file: 0, rank: 4 });
  await expect(tree.getByRole('button', { name: '1.Qa4+' })).toBeVisible();
  await expect(tree.getByRole('button', { name: '1.Qh5+' })).toBeVisible();
  await expect(page.getByTestId('course-quote')).toContainText('Black steps up.');
  await expect(hole).toHaveText('2.?');

  // Hint: the piece, then the move; either one counts the decision as missed.
  await page.getByTestId('lesson-hint').click();
  await expect(status).toHaveText('The marked piece moves.');
  await page.getByTestId('lesson-hint').click();
  await expect(status).toHaveText('Play the marked move.');
  await expect(page.getByTestId('lesson-hint')).toBeDisabled();
  expect(await segments(page)).toEqual(['miss', 'miss']);

  // A revealed move previews its position; Back to the lesson returns.
  await tree.getByRole('button', { name: '1.Qh5+' }).click();
  await expect(page.getByTestId('course-message')).toContainText('Also fine.');
  await expect(board).not.toHaveAttribute('data-your-move', 'true');
  await page.getByTestId('lesson-back-to-lesson').click();
  await expect(status).toHaveText('Play the marked move.');
  await expect(board).toHaveAttribute('data-your-move', 'true');
  await expect(tree).toHaveCount(0);

  await dragMove(page, { file: 0, rank: 4 }, { file: 0, rank: 8 });
  await expect(status).toHaveText('Chapter 1 done');
  expect(await segments(page)).toEqual(['miss', 'miss']);
  await expect(page.getByTestId('course-next')).toContainText('Finish the lesson');

  // Replay just the two you missed.
  await page.getByTestId('lesson-replay-missed').click();
  await expect.poll(() => segments(page)).toEqual(['cur', 'todo']);
  await expect(board).toHaveAttribute('data-your-move', 'true');
  await dragMove(page, { file: 3, rank: 1 }, { file: 0, rank: 4 });
  await expect.poll(() => segments(page)).toEqual(['ok', 'cur']);
});

test('/c/:slug opens creator demos only, never a course-day lesson', async ({ page }) => {
  await stubSession(page, null);
  await stubRpc(page);
  // A course lesson's slug is guessable and its course may not be granted yet.
  await page.goto(`/c/${LESSON_SLUG}`);
  await expect(page.getByTestId('course-not-found')).toBeVisible();
  // An outreach demo still plays.
  await page.goto('/c/hp-sicilian-pin-dzp2it');
  await expect(page.getByText('Punishing the Sicilian Pin Variation').first()).toBeVisible();
  await expect(page.getByTestId('course-not-found')).toHaveCount(0);
});

test.describe('course days on phones and in Safari/Firefox', () => {
  test('a course day is served without COEP, the rest of the app keeps it', async ({ page }) => {
    await stub(page);
    const day = await page.goto('/courses/french-complete-repertoire/1');
    expect(day?.headers()['cross-origin-embedder-policy']).toBeUndefined();
    const list = await page.goto('/courses');
    expect(list?.headers()['cross-origin-embedder-policy']).toBe('require-corp');
  });

  test('without credentialless iframes, opening a day from the app reloads it so the clip can load', async ({ page }) => {
    // Safari and Firefox: no credentialless iframes.
    await page.addInitScript(() => {
      delete (HTMLIFrameElement.prototype as unknown as Record<string, unknown>).credentialless;
    });
    await stub(page);
    await page.goto('/courses');
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
    const card = page.locator('[data-testid=course-card][data-slug=french-complete-repertoire]').first();
    await card.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/courses\/french-complete-repertoire\/1$/);
    await expect(page.getByTestId('course-lesson-drill')).toBeVisible();
    await expect.poll(() => page.evaluate(() => self.crossOriginIsolated)).toBe(false);
    await page.getByTestId('lesson-video-toggle').click();
    await expect(page.getByTestId('course-video').locator('iframe')).toHaveAttribute('src', /v5O0qL4Z6KY/);
  });

  for (const size of [
    { width: 390, height: 664 },
    { width: 375, height: 553 },
  ]) {
    test(`on a ${size.width}x${size.height} phone the whole lesson is on one screen`, async ({ page }) => {
      await page.setViewportSize(size);
      await stub(page);
      await page.goto('/courses/french-complete-repertoire/1');
      await expect(page.getByTestId('lesson-hint')).toBeVisible({ timeout: 20_000 });
      const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      const board = (await page.locator('cg-board').boundingBox())!;
      const header = await box('lesson-header');
      const coach = await box('course-coach');
      const actions = await box('lesson-actions');
      // Header, board, what was said, whose move: nothing under the fold.
      expect(header.y + header.height).toBeLessThanOrEqual(board.y);
      expect(coach.y).toBeGreaterThanOrEqual(board.y + board.height);
      expect(coach.height).toBeGreaterThan(90);
      expect(actions.y + actions.height).toBeLessThanOrEqual(size.height);
      // The clip takes the board's place while it is open.
      await page.getByTestId('lesson-video-toggle').click();
      await expect(page.getByTestId('lesson-board')).toBeHidden();
      const video = await box('lesson-video');
      expect(video.y + video.height).toBeLessThan((await box('lesson-actions')).y);
      await page.getByTestId('lesson-video-close').click();
      await expect(page.locator('cg-board')).toBeVisible();
    });
  };
});
