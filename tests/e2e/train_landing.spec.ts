import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// The /training landing/picker screen (train everything, or filter by
// opening/phase/pattern/situation first), plus the miss flow: three tries,
// then the answer (review round 2), and the autoplay pref (autoplay_refutation)
// in the board's gear.

function makeProfile(autoplayRefutation: boolean, showAnswerOnMiss = false) {
  return {
    id: 'e2e-user',
    display_name: 'E2E User',
    avatar_url: null,
    lichess_username: 'tester',
    chesscom_username: null,
    preferred_rated_only: false,
    preferred_time_controls: [],
    last_synced_lichess_at: null,
    last_synced_chesscom_at: null,
    created_at: '2026-01-01T00:00:00.000Z', // an existing player, not their first day
    current_streak_days: 0,
    longest_streak_days: 0,
    last_drill_local_date: null,
    timezone: null,
    board_theme: 'default',
    show_engine_evals: false,
    reveal_before_solve: false,
    autoplay_refutation: autoplayRefutation,
    show_answer_on_miss: showAnswerOnMiss,
  };
}

const PAST = new Date(Date.now() - 86_400_000).toISOString();
// White to play with the black queen en prise (gxh5) — any other move leaves
// White a whole queen down, so the engine genuinely grades a wrong try as a
// blunder instead of accepting it under the 5% rule, both on the first try
// and on a repeat try.
const FREE_QUEEN = '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1';

function makeBlunder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    game_id: 'g1',
    fen: FREE_QUEEN,
    move_number: 1,
    // Distinct from the wrong move played in the test (e1e2) so the feedback
    // takes the classify() path instead of the "repeated blunder" one.
    played_move: 'e1d1',
    correct_moves: [{ move: 'g4h5', eval: 900 }],
    eval_before: 900,
    eval_after: -800,
    eval_swing: 1700,
    side_to_move: 'white',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'opening',
    ...overrides,
  };
}

const GAME = {
  id: 'g1',
  platform: 'pgn',
  username: 'tester',
  opponent: 'rival',
  pgn: '',
  time_control: '600',
  rated: false,
  result: null,
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  eco: null,
  opening_name: null,
  user_color: 'white',
  user_rating: null,
  opponent_rating: null,
  clock_per_ply: [55000, 58000],
  total_plies: 2,
  parsed_metadata_at: null,
};

async function stubTrainingAuth(
  page: Page,
  opts: {
    autoplayRefutation: boolean;
    showAnswerOnMiss?: boolean;
    blunders: Record<string, unknown>[];
  },
) {
  return stubApp(page, {
    profile: makeProfile(opts.autoplayRefutation, opts.showAnswerOnMiss ?? false),
    blunders: opts.blunders,
    games: [GAME],
  });
}

async function dragMove(page: Page, from: { file: number; rank: number }, to: { file: number; rank: number }) {
  const board = page.locator('cg-board');
  await expect(board).toBeVisible();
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

// Ke2 — legal, but leaves the queen alive: a real blunder every time.
async function playWrongMove(page: Page) {
  await dragMove(page, { file: 4, rank: 1 }, { file: 4, rank: 2 });
}

test('the Blunders tab opens on today\'s blunders; Filter blunder type (the menu) opens the picker', async ({ page }) => {
  await stubTrainingAuth(page, { autoplayRefutation: true, blunders: [makeBlunder()] });
  await page.goto('/training');

  // Straight into the queue (2026-12-16 review, item 5), with a fixed total.
  await expect(page.getByText('White to play')).toBeVisible();
  await expect(page.getByTestId('drill-counter')).toHaveText('1 left');
  await expect(page.getByText(/you played/i)).toHaveCount(0);

  await page.getByTestId('drill-menu').click();
  await page.getByRole('menuitem', { name: 'Filter blunder type' }).click();
  await expect(page.getByRole('heading', { name: 'Filter blunder type' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Review \d+ blunders?/ })).toBeVisible();
  await expect(page.getByText('By opening')).toBeVisible();
  await expect(page.getByText('By phase')).toBeVisible();
  await expect(page.getByText('By pattern')).toBeVisible();
  await expect(page.getByText('By situation')).toBeVisible();
  // Openings and Endgames have their own tabs now.
  await expect(page.getByTestId('focus-openings')).toHaveCount(0);
  await expect(page.getByTestId('focus-endgames')).toHaveCount(0);

  // Picking a phase chip filters straight into the queue.
  await page.getByRole('button', { name: 'Opening', exact: true }).click();
  await expect(page.getByText(/Opening · \d+ position/)).toBeVisible();
  await expect(page.getByText('White to play')).toBeVisible();

  // The same menu item returns to the picker.
  await page.getByTestId('drill-menu').click();
  await page.getByRole('menuitem', { name: 'Filter blunder type' }).click();
  await expect(page.getByRole('heading', { name: 'Filter blunder type' })).toBeVisible();
});

test('an empty due queue skips the picker entirely', async ({ page }) => {
  // No sync this load: a first import would show the scan screen instead.
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  await stubTrainingAuth(page, { autoplayRefutation: true, blunders: [] });
  await page.goto('/training');
  await expect(page.getByText(/You're caught up/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Filter blunder type' })).toHaveCount(0);
});

test('a solve shows the verdict and the session summary', async ({ page }) => {
  await stubTrainingAuth(page, { autoplayRefutation: true, blunders: [makeBlunder()] });
  await page.goto('/training');

  await expect(page.getByText('White to play')).toBeVisible();
  // gxh5 — the correct move, captures the queen.
  await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 });
  const solved = page.getByTestId('drill-solved');
  await expect(solved.getByTestId('drill-verdict')).toContainText('gxh5');
  await expect(solved.getByTestId('drill-verdict')).toContainText('Best move');
  // The bar never claims the best move changed anything, and no line about the game move.
  await expect(page.getByTestId('drill-game-cost')).toHaveCount(0);
  await expect(solved.getByText('→')).toHaveCount(0);
  await expect(page.getByTestId('mastery-count')).toHaveText(/\d\/4 mastery/);
  await page.getByTestId('drill-next').click();

  const done = page.getByTestId('training-complete');
  await expect(done.getByTestId('complete-headline')).toContainText(/1 position trained|Today's workout/);
  await expect(done.getByTestId('session-segments').locator('[data-state="ok"]')).toHaveCount(1);
  await done.getByTestId('keep-training').click();
  await expect(page.getByTestId('training-complete')).toHaveCount(0);
});

async function startAndMiss(page: Page) {
  await page.goto('/training');
  await expect(page.getByText('White to play')).toBeVisible();
  await playWrongMove(page);
  await expect(page.getByTestId('drill-miss')).toHaveText(/That's a (blunder|mistake)|Incorrect/, { timeout: 60_000 });
}

/** Green arrows on the board (the answer). */
async function greenArrows(page: Page): Promise<number> {
  return page.locator('cg-container svg.cg-shapes line[stroke="#15781B"]').count();
}

/** Nothing gives the answer away: no answer panel, no solution, no green arrow. */
async function expectNoAnswer(page: Page) {
  await expect(page.getByTestId('drill-revealed')).toHaveCount(0);
  await expect(page.getByTestId('drill-answer')).toHaveCount(0);
  await expect(page.getByText('gxh5')).toHaveCount(0);
  expect(await greenArrows(page)).toBe(0);
}

/** A miss slides back to the position on its own: the board is live again. */
async function waitForSlideBack(page: Page, used: number) {
  // A miss holds on the board until Try again (walkthrough F4).
  await page.getByTestId('drill-slide-back').click();
  await expect(page.getByTestId('drill-miss')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('drill-tries')).toHaveAttribute('data-used', String(used));
  await expect(page.getByText('White to play')).toBeVisible();
}

test('a miss waits for Try again; misses 1 and 2 show no answer, the third reveals it', async ({ page }) => {
  await stubTrainingAuth(page, { autoplayRefutation: false, blunders: [makeBlunder()] });
  await startAndMiss(page);
  // The board holds the miss until Try again, on the board itself.
  await expect(page.getByTestId('drill-try-again')).toHaveCount(0);
  await expect(page.getByTestId('drill-slide-back-button')).toBeVisible();
  await waitForSlideBack(page, 1);
  await expectNoAnswer(page);

  await playWrongMove(page);
  await expect(page.getByTestId('drill-miss')).toBeVisible({ timeout: 60_000 });
  await expectNoAnswer(page);
  await waitForSlideBack(page, 2);
  await expectNoAnswer(page);

  await playWrongMove(page);
  await expect(page.getByTestId('drill-miss')).toBeVisible({ timeout: 60_000 });
  await expectNoAnswer(page);
  const revealed = page.getByTestId('drill-revealed');
  await expect(revealed).toBeVisible({ timeout: 10_000 });
  await expect(revealed.getByTestId('drill-answer')).toHaveText(/gxh5 · The answer/);
  await expect(revealed.getByTestId('drill-tries')).toHaveAttribute('data-used', '3');
  await expect.poll(() => greenArrows(page)).toBe(1);
  // A miss stays on the count until it's solved.
  await expect(page.getByTestId('drill-counter')).toHaveText('1 left');
  await expect(page.getByTestId('session-bar')).toHaveAttribute('data-done', '0');
  // The answer is played out on the board before Next shows.
  await expect(revealed.getByTestId('drill-play-answer')).toBeVisible();
  await expect(revealed.getByTestId('drill-next')).toHaveCount(0);
  await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 });
  await page.getByTestId('drill-next').click();
  // It comes back before the session ends, and solving it finishes the session.
  await expect(page.getByTestId('drill-title')).toHaveText('Missed ones');
  await expect(page.getByTestId('drill-counter')).toHaveText('1 left');
  await expect(page.getByTestId('drill-tries')).toHaveAttribute('data-used', '0');
  await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 });
  await expect(page.getByTestId('drill-counter')).toHaveText('0 left');
  await expect(page.getByTestId('session-bar')).toHaveAttribute('data-done', '1');
  await page.getByTestId('drill-next').click();
  await expect(page.getByTestId('training-complete')).toBeVisible();
});

test('the show-answer profile flag no longer reveals early: still three tries', async ({ page }) => {
  // Lower-rated accounts got show_answer_on_miss at onboarding; it used to
  // put the answer on the board after the first miss.
  await stubTrainingAuth(page, { autoplayRefutation: true, showAnswerOnMiss: true, blunders: [makeBlunder()] });
  await startAndMiss(page);
  await waitForSlideBack(page, 1);
  await expectNoAnswer(page);
});

test('a tap on the board during a miss slides it back at once', async ({ page }) => {
  await stubTrainingAuth(page, { autoplayRefutation: true, blunders: [makeBlunder()] });
  await startAndMiss(page);
  await expect(page.getByTestId('drill-slide-back')).toContainText(/Try again \(Space\)|Tap to try again/);
  await page.getByTestId('drill-slide-back').click();
  await expect(page.getByTestId('drill-miss')).toHaveCount(0, { timeout: 1_000 });
  await expect(page.getByText('White to play')).toBeVisible();
});

test('the board gear toggles autoplay; the answer has no setting', async ({ page }) => {
  const rec = await stubTrainingAuth(page, { autoplayRefutation: true, blunders: [makeBlunder()] });
  await page.goto('/training');
  await expect(page.getByText('White to play')).toBeVisible();

  await page.getByRole('button', { name: 'Drill settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Drill settings' });
  await expect(dialog.getByLabel(/Show the answer/)).toHaveCount(0);
  await dialog.getByLabel(/Autoplay the lines/).uncheck();
  await expect
    .poll(() => rec.callsTo('profile.update').map((c) => c.args.patch))
    .toEqual(expect.arrayContaining([expect.objectContaining({ autoplay_refutation: false })]));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
