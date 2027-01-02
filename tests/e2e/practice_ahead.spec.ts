import { expect, test, type Page } from '@playwright/test';
import { E2E_USER, stubApp, type RpcHandlers, type StubUser } from './helpers/api';

// The training loop never dead-ends: an openings session stays in openings
// through "Keep training", every empty queue offers "Practice ahead"
// (blunders.upcoming, drilled through the normal SR rules), and /training's
// landing has Openings and Endgames focuses that lead back to their pages.

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const SOON = new Date(Date.now() + 2 * 86_400_000).toISOString();
const LATER = new Date(Date.now() + 5 * 86_400_000).toISOString();

const PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  avatar_url: null,
  lichess_username: 'tester',
  chesscom_username: null,
  preferred_rated_only: false,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  // An existing player (not their first day, so no first-day summary).
  created_at: '2026-01-01T00:00:00.000Z',
  current_streak_days: 0,
  longest_streak_days: 0,
  last_drill_local_date: null,
  timezone: null,
  board_theme: 'default',
  show_engine_evals: false,
  reveal_before_solve: false,
  autoplay_refutation: false,
  show_answer_on_miss: false,
  commitment_level: 'regular',
  daily_positions_goal: 10,
  daily_games_goal: 1,
};

// White to play with the black queen en prise: gxh5 is the only good move.
const FREE_QUEEN = '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1';

function tactic(overrides: Record<string, unknown> = {}) {
  return {
    id: 't1',
    game_id: 'g1',
    kind: 'tactic',
    fen: FREE_QUEEN,
    move_number: 1,
    played_move: 'e1d1',
    correct_moves: [{ move: 'g4h5', eval: 900 }],
    eval_before: 900,
    eval_after: -800,
    eval_swing: 1700,
    side_to_move: 'white',
    cycle_number: 1,
    last_drilled_at: PAST,
    next_drill_at: PAST,
    times_correct: 1,
    times_attempted: 1,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'middlegame',
    ...overrides,
  };
}

const THEORY = {
  openingFamily: "King's Pawn Game",
  openingName: "King's Pawn Game: Wayward Queen Attack",
  theoryMoves: [{ uci: 'g1f3', san: 'Nf3', games: 900, share: 80, moverWinPct: 38, tier: 'otb' }],
  positionGames: 1100,
  source: 'book',
  v: 2,
};

function opening(overrides: Record<string, unknown> = {}) {
  return {
    id: 'o1',
    game_id: 'g1',
    kind: 'opening',
    // After 1.e4 e5 the user played 2.Qh5; theory is Nf3.
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    move_number: 2,
    played_move: 'd1h5',
    correct_moves: [{ move: 'g1f3', eval: 30 }],
    eval_before: 30,
    eval_after: -40,
    eval_swing: 70,
    side_to_move: 'white',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'opening',
    solution_line: null,
    drill_data: THEORY,
    ...overrides,
  };
}

// A later opening drill from the same game (after 2...Nc6), not due yet.
const UPCOMING_OPENING = opening({
  id: 'o2',
  fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3',
  move_number: 3,
  played_move: 'f1c4',
  correct_moves: [{ move: 'h5f3', eval: 10 }],
  next_drill_at: SOON,
  drill_data: { ...THEORY, theoryMoves: [{ uci: 'h5f3', san: 'Qf3', games: 50, share: 60, moverWinPct: 40, tier: 'otb' }] },
});

const GAME = {
  id: 'g1',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 *',
  time_control: '600',
  rated: false,
  result: '0-1',
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  eco: null,
  opening_name: null,
  opening_family: "King's Pawn Game",
  user_color: 'white',
  user_rating: null,
  opponent_rating: null,
  clock_per_ply: null,
  total_plies: 6,
  parsed_metadata_at: null,
};

/**
 * The theory exit behind a due opening drill, so /openings shows its card and
 * "Start: King's Pawn Game" drills it (the opening is the only one, so it is
 * picked as Working on by default).
 */
function deviationFor(b: Record<string, unknown>) {
  const fen = String(b.fen);
  return {
    id: `d-${b.id}`,
    user_id: 'e2e-user',
    game_id: 'g1',
    status: 'user_left',
    rule_version: 3,
    ply: 3,
    move_number: 2,
    user_color: 'white',
    fen_before: fen,
    epd_before: fen.split(' ').slice(0, 4).join(' '),
    played_uci: 'd1h5',
    played_san: 'Qh5',
    reason: 'not_in_book',
    theory_moves: THEORY.theoryMoves,
    position_games: 1000,
    played_games: 0,
    eval_before: 30,
    eval_after: -40,
    chances_lost: 12,
    classification: 'mistake',
    eval_depth: 18,
    evaluated_at: PAST,
    book_tier: 'otb',
    blunder_id: b.id,
    opening_family: "King's Pawn Game",
    opening_name: THEORY.openingName,
    eco: 'C20',
    created_at: PAST,
  };
}

async function stub(
  page: Page,
  blunders: Record<string, unknown>[],
  opts: {
    profile?: Record<string, unknown>;
    sessions?: Record<string, unknown>[];
    supporter?: boolean;
    rpc?: RpcHandlers;
    user?: StubUser;
  } = {},
) {
  const rec = await stubApp(page, {
    ...(opts.user ? { user: opts.user } : {}),
    profile: { ...PROFILE, ...opts.profile },
    blunders,
    games: [GAME],
    deviations: blunders
      .filter((b) => b.kind === 'opening' && String(b.next_drill_at) <= new Date().toISOString())
      .map(deviationFor),
    ...(opts.sessions ? { sessions: opts.sessions } : {}),
    rpc: {
      // Supporters train past their daily goal; free players stop at it.
      'supporters.mine': () =>
        opts.supporter
          ? { status: 'active', current_period_end: null, cancel_at_period_end: false, first_supported_at: new Date().toISOString() }
          : null,
      // The SR write lands on the seeded row, so the next queue sees it.
      'blunders.updateAfterDrill': (a) => {
        const row = blunders.find((b) => b.id === a.id);
        if (row) Object.assign(row, a.patch ?? {});
        return null;
      },
      'sessions.create': (a) => ({
        id: 's1',
        user_id: 'e2e-user',
        started_at: new Date().toISOString(),
        ended_at: null,
        local_date: a.localDate,
        blunders_attempted: 0,
        blunders_correct: 0,
        cycles_completed: 0,
      }),
      ...opts.rpc,
    },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  return rec;
}

async function dragMove(page: Page, from: { file: number; rank: number }, to: { file: number; rank: number }) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = await board.boundingBox();
  expect(box).not.toBeNull();
  const { x, y, width } = box!;
  const sq = width / 8;
  const fromPx = { x: x + sq * from.file + sq / 2, y: y + sq * (8 - from.rank) + sq / 2 };
  const toPx = { x: x + sq * to.file + sq / 2, y: y + sq * (8 - to.rank) + sq / 2 };
  await page.mouse.move(fromPx.x, fromPx.y);
  await page.mouse.down();
  await page.mouse.move(toPx.x, toPx.y, { steps: 8 });
  await page.mouse.up();
}

test('an openings session stays on its opening: Keep going never leaks into the main queue', async ({ page }) => {
  await stub(page, [opening(), UPCOMING_OPENING, tactic()]);
  // The way /openings' "Review N due" starts it (not the plan card: the
  // plan's buttons start a plan run, which moves on to the next step).
  await page.goto('/dashboard');
  await navigateWithState(page, '/training', { kindFilter: 'opening', returnTo: '/openings' });

  await expect(page).toHaveURL(/\/training$/);
  await expect(page.getByTestId('training-focus-banner')).toContainText('Opening reviews · 1 position');
  await page.getByTestId('skip-intro').click();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play');
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 }); // Nf3
  await expect(page.getByTestId('opening-verdict')).toContainText('Book move');
  await page.keyboard.press('Space');

  const done = page.getByTestId('training-complete');
  await expect(done).toBeVisible();
  await expect(done.getByTestId('complete-headline')).toHaveText("King's Pawn Game: 1 position trained");
  // Two choices and a link: no lesson, no plan step, no second way back.
  await expect(done.getByTestId('plan-run-go')).toHaveCount(0);
  await expect(done.locator('button:not([data-testid="gold-tally-pitch"])')).toHaveText(['Keep going', 'Back to the dashboard']);
  await done.getByTestId('keep-training').click();

  // Still this opening (never the due tactic): the new position first, then the one just played.
  await expect(page.getByTestId('training-focus-banner')).toContainText("King's Pawn Game · 2 positions");
  await page.getByTestId('skip-intro').click();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play');

  await page.getByTestId('training-focus-banner').getByRole('button', { name: 'Back to Openings' }).click();
  await expect(page).toHaveURL(/\/openings$/);
});

test('a clear queue offers Practice ahead from the plan, and it drills through the SR rules', async ({ page }) => {
  const upcomingTactic = tactic({ next_drill_at: SOON });
  const rec = await stub(page, [upcomingTactic, tactic({ id: 't2', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', correct_moves: [{ move: 'h1h8', eval: 900 }], next_drill_at: LATER })]);
  await page.goto('/dashboard');
  // Nothing due: the plan's one button practices ahead.
  await page.getByTestId('plan-start').click();

  await expect(page.getByText('White to play')).toBeVisible();
  await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 }); // gxh5
  await expect(page.getByTestId('drill-solved')).toBeVisible();
  // Not due yet, so it's practice: mastery stays put and so does the due date
  // (advanceSr); the drill time still lands.
  await expect(page.getByTestId('sr-practice')).toContainText('Practice. Mastery moves when');
  const write = await rec.waitFor('blunders.updateAfterDrill', (a) => a.id === 't1');
  expect(write.args.patch).toMatchObject({ cycle_number: 1, next_drill_at: new Date(SOON).toISOString() });
  const calls = rec.callsTo('blunders.upcoming');
  expect(calls.length).toBeGreaterThan(0);
  expect(calls[0].args).toMatchObject({ excludeKind: 'opening', limit: 10 });
});

test('an empty /training offers Practice ahead instead of a dead end', async ({ page }) => {
  await stub(page, [tactic({ next_drill_at: SOON })]);
  await page.goto('/training');
  const empty = page.getByTestId('training-empty');
  await expect(empty.getByRole('heading', { name: "You're caught up" })).toBeVisible();
  await expect(page.getByText(/tomorrow/i)).toHaveCount(0);
  await empty.getByTestId('practice-ahead').click();
  await expect(page.getByTestId('training-focus-banner')).toContainText('Practice ahead · 1 position');
  await expect(page.getByText('White to play')).toBeVisible();
});

test('the empty state waits for the practice-ahead lookup instead of flashing a dead end', async ({ page }) => {
  await stub(page, [tactic({ next_drill_at: SOON })]);
  // Hold blunders.upcoming back, as after a finished focus whose writes just
  // dropped the cached lookup.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/rpc/blunders.upcoming', async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('/training');
  const empty = page.getByTestId('training-empty');
  await expect(empty.getByTestId('training-empty-pending')).toBeVisible();
  await expect(empty.getByText("Nothing to drill yet. Play a game and we'll find fresh material.")).toHaveCount(0);
  await expect(empty.getByRole('button', { name: /Check for new games|Pick a focus/ })).toHaveCount(0);
  release();
  await expect(empty.getByTestId('practice-ahead')).toBeVisible();
  await expect(empty.getByTestId('training-empty-pending')).toHaveCount(0);
  await expect(empty.getByText('Keep going with the positions due next. Results count like any review.')).toBeVisible();
});

// The /training picker's Openings and Endgames tiles were removed on
// 2026-12-16 (review, item 5): those have their own tabs and plan steps.

// Today's positions goal (1) is already met by an earlier session, so the
// session below finishes the Train step and nothing else.
function goalMetToday(attempted = 1) {
  return [
    {
      id: 's0',
      user_id: 'e2e-user',
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      local_date: new Date().toLocaleDateString('en-CA'),
      blunders_attempted: attempted,
      blunders_correct: attempted,
      cycles_completed: 0,
    },
  ];
}

/** Navigate in-app with React Router location state, as a Link/navigate() would. */
async function navigateWithState(page: Page, path: string, state: Record<string, unknown>) {
  await page.evaluate(
    ([p, st]) => {
      window.history.pushState({ usr: st, key: 'e2e', idx: 1 }, '', p as string);
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    },
    [path, state] as const,
  );
}

async function solveFreeQueen(page: Page) {
  await expect(page.getByText('White to play')).toBeVisible();
  await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 }); // gxh5
  await expect(page.getByTestId('drill-solved')).toBeVisible();
  await page.keyboard.press('Space');
}

test('a finished session says "Session done" and points at the next step while the plan is open', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('pc:plan-done-shown'));
  await stub(page, [tactic(), UPCOMING_OPENING], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(),
    supporter: true,
  });
  await page.goto('/training');
  await solveFreeQueen(page);

  const done = page.getByTestId('training-complete');
  await expect(done).toBeVisible();
  // The positions goal is met, but the Openings step isn't: not "Today's workout: done".
  const next = done.getByTestId('plan-run-go');
  await expect(next).toHaveText('Start openings');
  await expect(done.getByTestId('complete-headline')).toHaveText('1 position trained');
  await expect(done.getByRole('heading', { name: "Today's workout: done" })).toHaveCount(0);
  await next.click();
  await expect(page.getByTestId('training-focus-banner')).toContainText('Opening reviews · practice ahead · 1 position');
});

test('"Today\'s plan: done" shows once every plan step is done', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('pc:plan-done-shown'));
  await stub(page, [tactic()], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(),
    supporter: true,
    rpc: {
      // Today's two endgames (practice ones) are already played.
      'endgamePractice.list': () =>
        ['lucena', 'philidor'].map((position_id) => ({ position_id, status: 'passed', attempts: 1, last_played_at: new Date().toISOString() })),
      'reviews.candidate': () => ({ game_id: 'g-last', opponent: 'rival99' }),
      'blunders.dueBetweenCount': () => 4,
      'bots.progress': () => ({ progress: [], beaten: [], story: { rating: null, selfRating: null, dealAcceptedAt: null, solved: 0 } }),
    },
  });
  await page.goto('/training');
  await solveFreeQueen(page);
  const done = page.getByTestId('training-complete');
  await expect(done.getByRole('heading', { name: "Today's workout: done" })).toBeVisible();
  // The collapsed summary and Explore (2026-12-16 review, item 10).
  await expect(done.getByTestId('plan-done')).toContainText("Today's workout is done");
  await expect(done.getByTestId('plan-run-go')).toHaveCount(0);
  // Why tomorrow (audit 3.5): what's due and the streak bonus a session then reaches.
  await expect(done.getByTestId('complete-tomorrow-due')).toHaveText('4 positions due');
  await expect(done.getByTestId('complete-tomorrow-streak')).toHaveText(/Your streak bonus goes to \+\d+%/);
  // Day 0, no challenger beaten yet: the campaign's first duel and its gold lead, then the last game (audit 3.3, 3.4).
  const rows = done.getByTestId('recommended').getByRole('listitem');
  await expect(rows.first()).toContainText('Play Radomir');
  await expect(rows.first()).toContainText('+100 gold for a first win');
  await expect(rows.nth(1)).toContainText('Review your last game');
  await rows.first().getByRole('button').click();
  // No strength picked yet: the duel sends them to the campaign map first.
  await expect(page).toHaveURL(/\/play\/lord-of-the-board$/);
});

test('a free player stops at 20 blunders a day, whatever the plan says: the lock, its countdown and the sheet', async ({ page }) => {
  // Nothing but blunders in the plan: they're done, so the way on is the sheet.
  const rec = await stub(page, [tactic()], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0, daily_plan: { order: ['train'] } },
    sessions: goalMetToday(20),
  });
  // The plan's own "done" screen shows once a day; this is the next visit.
  await page.goto('/training');
  await expect(page.getByTestId('plan-done')).toBeVisible();
  await page.goto('/training');
  // Blunders opens straight into today's queue, which is already used up.
  const done = page.getByTestId('training-complete');
  await expect(done.getByTestId('complete-headline')).toHaveText("Today's free blunders are used");
  await expect(done.getByTestId('training-capped')).toContainText('You fixed your 20 blunders for today.');
  await expect(done.getByTestId('daily-limit-countdown')).toContainText(/Unlocks in (\d+h \d\dm|\d+m \d\ds|\d+s)/);
  // One tap to checkout on monthly; "See plans" opens the sheet.
  await expect(done.getByTestId('training-capped-upsell')).toHaveText('Become a Baron');
  await expect(done.getByTestId('training-capped-terms')).toContainText('$12/month');
  await done.getByTestId('training-capped-plans').click();

  const sheet = page.getByTestId('daily-limit');
  await expect(sheet).toContainText('You fixed your 20 blunders for today.');
  await expect(sheet.getByTestId('daily-limit-timer')).toHaveText(/^(\d+h \d\dm|\d+m \d\ds|\d+s)$/);
  // One step: the player as a Baron, Free vs Baron, the plans, the founder offer and checkout.
  await expect(sheet.getByTestId('baron-showcase')).toContainText('You, as a Baron');
  await expect(sheet.getByTestId('founder-offer')).toContainText('Founder call + game diagnosis');
  await expect(sheet.getByTestId('founder-offer-left')).toHaveText('100 only');
  await expect(sheet.getByTestId('baron-compare')).toContainText('No limit');
  // Monthly is preselected: $12 a month; annual is $5 a month, billed $60 a year.
  await expect(sheet.getByTestId('supporter-plan-monthly')).toHaveAttribute('aria-checked', 'true');
  await expect(sheet.getByTestId('supporter-plan-monthly')).toContainText('$12a month');
  await expect(sheet.getByTestId('supporter-plan-annual')).toContainText('$5Billed $60/yr');
  await expect(sheet.getByTestId('supporter-plan-lifetime')).toContainText('$250Limited to 25');
  await expect(sheet.getByTestId('supporter-unlock-checkout')).toHaveText('Become a Baron');
  // No session started: the board never showed and nothing was written.
  await expect(page.locator('cg-board')).toHaveCount(0);
  expect(rec.callsTo('blunders.updateAfterDrill')).toHaveLength(0);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
});

test('a used-up step just says Done; tapping it shows the countdown', async ({ page }) => {
  await stub(page, [tactic(), UPCOMING_OPENING], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(20),
  });
  await page.goto('/dashboard');
  const step = page.getByTestId('plan-step-train');
  await expect(step.getByTestId('plan-step-train-count')).toHaveText('Done');
  await expect(step.getByTestId('plan-step-train-unlocks')).toHaveCount(0);
  await page.getByTestId('plan-step-train-open').click();
  await expect(page.getByTestId('daily-limit')).toContainText("Today's free blunders are used");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('the limit sheet leads with the blunders never trained, and how long the free plan takes', async ({ page }) => {
  const fresh = Array.from({ length: 45 }, (_, i) =>
    tactic({ id: `n${String(i).padStart(2, '0')}`, cycle_number: 0, times_attempted: 0, last_drilled_at: null }),
  );
  await stub(page, [tactic(), ...fresh], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(20),
  });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-train-open').click();
  const sheet = page.getByTestId('daily-limit');
  await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('45 blunders still waiting');
  await expect(sheet.getByTestId('daily-limit-body')).toHaveText("You have 45 blunders from your own games you've never trained.");
  await expect(sheet.getByTestId('daily-limit-pace')).toHaveText('At 20 a day, that takes 3 days. Barons can clear them today.');
});

test('the day-0 test: a generous-arm account trains past 20 on its first day only', async ({ page }) => {
  // The arm is pinned the way PostHog would leave it (the flag is flag-only).
  await page.addInitScript(() => localStorage.setItem('pc:exp:day0-limit:e2e-user', 'generous'));
  await stub(page, [tactic(), UPCOMING_OPENING], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(20),
  });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-train-open').click();
  await expect(page.getByTestId('daily-limit')).toHaveCount(0);
  await expect(page).toHaveURL(/\/training/);
});

test('the day-0 test never raises the limit after the first day', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pc:exp:day0-limit:e2e-user', 'generous'));
  await stub(page, [tactic(), UPCOMING_OPENING], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(20),
    user: { ...E2E_USER, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() },
  });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-train-open').click();
  await expect(page.getByTestId('daily-limit')).toContainText("Today's free blunders are used");
});

test('supporters keep training past the goal with no lock', async ({ page }) => {
  await stub(page, [tactic(), UPCOMING_OPENING], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(),
    supporter: true,
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('plan-step-train-unlocks')).toHaveCount(0);
  await page.goto('/training');
  await expect(page.getByTestId('limit-banner-positions')).toHaveCount(0);
});

test('supporters get a heart by their name, and nobody gets a blunder counter in the sidebar', async ({ page }) => {
  await stub(page, [tactic()], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(),
    supporter: true,
  });
  await page.goto('/dashboard');
  await expect(page.locator('aside').getByTestId('nav-supporter-mark')).toBeVisible();
  await expect(page.getByTestId('usage-meter')).toHaveCount(0);
});

const NOW = new Date().toISOString();
const reviewedToday = (id: string) => opening({ id, last_drilled_at: NOW, next_drill_at: SOON, cycle_number: 1, times_attempted: 1, times_correct: 1 });

test('a 1-blunder plan that is done still trains: more blunders, no lock', async ({ page }) => {
  await stub(page, [tactic(), tactic({ id: 't2', fen: '4k3/8/8/7q/6P1/8/8/3K4 w - - 0 1' })], {
    profile: { commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    sessions: goalMetToday(),
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('plan-step-train-unlocks')).toHaveCount(0);
  await page.goto('/training');
  // The plan is met, so the session holds everything due.
  await expect(page.getByTestId('drill-counter')).toHaveText('2 left');
});

// Opening reviews follow the plan level (2026-12-16): Consistent 1, Improver 3, Serious 3, Prodigy 5.

test('opening reviews stop at 5 a day for free players on every plan, mid-session too', async ({ page }) => {
  // Four reviewed today, two due (the same position twice, so either order solves the same way).
  // o3 is the same position with other castling rights, so it is its own theory exit.
  const o3Fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w Kkq - 0 2';
  const rec = await stub(page, [...['od1', 'od2', 'od3', 'od4'].map(reviewedToday), opening(), opening({ id: 'o3', fen: o3Fen })]);
  await page.goto('/openings');
  await page.getByTestId('opening-card').first().click();
  await page.getByTestId('drill-opening').click();
  await page.getByTestId('skip-intro').click();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play');
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 }); // Nf3
  await expect(page.getByTestId('opening-verdict')).toContainText('Book move');
  await page.keyboard.press('Space');

  // The fifth review of the day was the last one: the second due drill waits.
  const done = page.getByTestId('training-complete');
  await expect(done.getByTestId('complete-headline')).toHaveText("King's Pawn Game: 1 position trained");
  expect(rec.callsTo('blunders.updateAfterDrill')).toHaveLength(1);
  // The checkout stays, with the plan's next goal under it (2026-12-30 audit: no way to pay here).
  await expect(done.locator('button:not([data-testid="gold-tally-pitch"])')).toHaveText(['Become a Baron', 'See plans', 'Start endgames', 'Back to the dashboard']);
});

test('with 5 openings reviewed today, Review on /openings opens the daily-limit sheet', async ({ page }) => {
  await stub(page, ['od1', 'od2', 'od3', 'od4', 'od5'].map(reviewedToday).concat([opening()]));
  await page.goto('/openings');
  await page.getByTestId('opening-card').first().click();
  await page.getByTestId('drill-opening').click();
  await expect(page.getByTestId('daily-limit')).toContainText('You reviewed your 5 openings for today.');
  await expect(page).toHaveURL(/\/openings\?opening=/);
  // The sheet leads somewhere free: playing a bot closes it and opens the ladder.
  await page.getByTestId('daily-limit').getByTestId('keep-playing-bot').click();
  await expect(page.getByTestId('daily-limit')).toHaveCount(0);
  await expect(page).toHaveURL(/\/play$/);
});

test('Improver asks for 3 openings a day: a fourth is still open', async ({ page }) => {
  await stub(page, [reviewedToday('od1'), reviewedToday('od2'), reviewedToday('od3'), opening()]);
  await page.goto('/openings');
  await page.getByTestId('opening-card').first().click();
  await page.getByTestId('drill-opening').click();
  await expect(page).toHaveURL(/\/training$/);
  await expect(page.getByTestId('daily-limit')).toHaveCount(0);
});

/** Solve the Wayward Queen opening drill (Nf3) and move on. */
async function solveOpening(page: Page) {
  // The intro replay finishes by itself; skipping it is optional.
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play', { timeout: 10_000 });
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 }); // Nf3
  await expect(page.getByTestId('opening-verdict')).toContainText('Book move');
  await page.keyboard.press('Space');
}

test('Keep training after an openings session never goes past 5 a day', async ({ page }) => {
  const upcoming = (id: string) => opening({ id, next_drill_at: SOON });
  const o3Fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w Kkq - 0 2';
  await stub(page, [reviewedToday('od1'), reviewedToday('od2'), opening(), opening({ id: 'o3', fen: o3Fen }), upcoming('u1'), upcoming('u2'), upcoming('u3')]);
  // Today's opening count refetches slower than the next queue, as on a slow
  // network: the next session must wait for it instead of using the cached one.
  let countLoads = 0;
  await page.route('**/api/rpc/blunders.drillsOfKind', async (route) => {
    if (++countLoads > 1) await new Promise((r) => setTimeout(r, 1_500));
    await route.fallback();
  });
  await page.goto('/openings');
  await page.getByTestId('opening-card').first().click();
  await page.getByTestId('drill-opening').click();
  await solveOpening(page);
  await solveOpening(page);

  const done = page.getByTestId('training-complete');
  await expect(done.getByTestId('complete-headline')).toHaveText("King's Pawn Game: 2 positions trained");
  await done.getByTestId('keep-training').click();

  // Four of today's five are used: the next session gets exactly one more.
  await expect(page.getByTestId('training-focus-banner')).toContainText("King's Pawn Game");
  await solveOpening(page);
  await expect(done.getByTestId('complete-headline')).toHaveText("King's Pawn Game: 1 position trained");
  // Five reviewed: openings are done for today, so the way on is the next goal.
  await expect(done.getByTestId('keep-training')).toHaveCount(0);
  await expect(done.getByTestId('plan-run-go')).toBeVisible();
});

test('a plan run finishes the Openings step, then waits for a tap to start the next step', async ({ page }) => {
  await stub(page, [reviewedToday('od1'), reviewedToday('od2'), opening(), opening({ id: 'o3' }), tactic()]);
  await page.goto('/dashboard');
  const step = page.getByTestId('plan-step-openings');
  // Improver: 3 a day (there are 4 opening drills).
  await expect(step).toContainText('2 of 3');
  await page.getByTestId('plan-step-openings-open').click();

  // Only the one review the step still needs, then the step is done.
  await solveOpening(page);
  const done = page.getByTestId('training-complete');
  await expect(done.getByTestId('complete-headline')).toHaveText("King's Pawn Game: 1 position trained");
  // One way forward, one way back; nothing moves on by itself.
  await expect(done.locator('button:not([data-testid="gold-tally-pitch"])')).toHaveText(['Start blunders', 'Back to the dashboard']);
  await page.waitForTimeout(4_000);
  await expect(done).toBeVisible();

  // The tap starts the Train step, which leaves the opening drill out.
  await done.getByTestId('plan-run-go').click();
  await expect(page.getByText('White to play')).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('cg-board')).toBeVisible();
});

// Snooze left the drill panel on 2026-12-16 (review, item 3); the store action stays.
