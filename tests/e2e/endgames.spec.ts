import { expect, test, type Page } from '@playwright/test';
import { stubApp, type StubAppOptions } from './helpers/api';

// Endgame trainer: adjudicated play-outs vs the engine. Uses a KQ vs K position
// where g5-g7 is checkmate (terminal success) and g5-g6 is stalemate (terminal
// fail on a win target) so both paths resolve without waiting on the 10-move
// hold adjudication.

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
  created_at: new Date().toISOString(),
  current_streak_days: 0,
  longest_streak_days: 0,
  last_drill_local_date: null,
  timezone: null,
  board_theme: 'default',
  show_engine_evals: false,
  reveal_before_solve: false,
  // Drill-feedback prefs pinned so the slip-viewer tests stay static; the
  // show-the-answer test below overrides them.
  autoplay_refutation: false,
  show_answer_on_miss: false,
};

const PAST = new Date(Date.now() - 86_400_000).toISOString();

// White: Kf6, Qg5. Black: Kh8. Qg7# mates; Qg6?? stalemates.
const KQK_WIN = '7k/8/5K2/6Q1/8/8/8/8 w - - 0 60';

const GAME = {
  id: 'g1',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: '',
  time_control: '600+0',
  rated: true,
  result: '0-1',
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  eco: null,
  opening_name: null,
  user_color: 'white',
  user_rating: 1500,
  opponent_rating: 1500,
  clock_per_ply: null,
  total_plies: 120,
  parsed_metadata_at: null,
};

function makeEndgameDrillRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b-endgame',
    game_id: 'g1',
    fen: KQK_WIN,
    move_number: 60,
    played_move: 'g5g6',
    correct_moves: [{ move: 'g5g7', eval: 9999 }],
    eval_before: 9999,
    eval_after: 0,
    eval_swing: 50,
    side_to_move: 'white',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'endgame',
    solution_line: { pv: ['g5g7'], playedPv: [], v: 1 },
    motifs: [],
    kind: 'endgame',
    drill_data: { deservedResult: 'win', sourceGameId: 'g1', v: 1 },
    ...overrides,
  };
}

const SCENARIO = {
  id: 's1',
  user_id: 'e2e-user',
  game_id: 'g1',
  blunder_id: 'b1',
  start_fen: KQK_WIN,
  user_color: 'white',
  deserved_result: 'win',
  actual_result: 'loss',
  status: 'pending',
  attempts: 0,
  last_played_at: null,
  created_at: PAST,
};

/** The first visit's walkthrough (auto-start + bubble) already seen. */
async function skipIntro(page: Page) {
  await page.addInitScript(() => localStorage.setItem('pc:endgames-intro:e2e-user', 'done'));
}

async function stubEndgameAuth(
  page: Page,
  opts: {
    blunders: Record<string, unknown>[];
    scenarios: Record<string, unknown>[];
    profile?: Record<string, unknown>;
    rpc?: StubAppOptions['rpc'];
    intro?: boolean;
  },
) {
  if (!opts.intro) await skipIntro(page);
  return stubApp(page, {
    profile: { ...PROFILE, ...opts.profile },
    blunders: opts.blunders,
    endgameScenarios: opts.scenarios,
    games: [GAME],
    rpc: opts.rpc,
  });
}

/** Endgames list → the ending your game belongs to → that game, on the board. */
async function openOwn(page: Page) {
  await page.getByTestId('endgames-own').getByTestId('endgame-theme').first().click({ timeout: 30_000 });
  await page.getByTestId('theme-own').getByTestId('endgame-card').first().click();
}

async function dragMove(
  page: Page,
  from: { file: number; rank: number },
  to: { file: number; rank: number },
) {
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

// The play-out becomes movable once the opening engine eval lands.
async function waitForSolving(page: Page) {
  await expect(page.getByText(/Loading position|Setting up the position/)).toHaveCount(0, {
    timeout: 60_000,
  });
}

test('an endgame drill in the training queue is played out and passes on mate', async ({
  page,
}) => {
  await stubEndgameAuth(page, { blunders: [makeEndgameDrillRow()], scenarios: [] });
  await page.goto('/training');

  // Concealed presentation — same prompt as a tactic drill.
  await expect(page.getByText('White to play')).toBeVisible({ timeout: 30_000 });
  await waitForSolving(page);

  // Qg7# — terminal success.
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByText(/Checkmate — converted|Win secured/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole('button', { name: /Next/ })).toBeVisible();
});

test('stalemating in a training-queue play-out fails the drill', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [makeEndgameDrillRow()], scenarios: [] });
  await page.goto('/training');

  await expect(page.getByText('White to play')).toBeVisible({ timeout: 30_000 });
  await waitForSolving(page);

  // Qg6?? — stalemate, forfeits the win.
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 6 });
  await expect(page.getByText(/Stalemate — the win slipped away/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId('drill-next')).toBeVisible();
  // "Try again" replays the same play-out right here.
  await page.getByTestId('drill-try-again').click();
  await expect(page.getByText('White to play')).toBeVisible({ timeout: 30_000 });
});

test('the endgames tab lists dropped endgames and rescues one on mate', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO] });
  await page.goto('/endgames');

  // One card per scenario: the goal, the type, the game, a board preview.
  await expect(page.getByRole('heading', { name: 'From your games' })).toBeVisible({ timeout: 30_000 });
  // The list groups your games by the ending that explains them.
  const theme = page.getByTestId('endgames-own').getByTestId('endgame-theme');
  await expect(theme).toHaveCount(1);
  await expect(theme).toContainText('Queen checkmate');
  await expect(theme).toContainText('1 from your games');
  // Nothing played yet, so nothing is back for review. No rating: 1500 + 200 → 1800.
  await expect(page.getByTestId('endgames-due')).toHaveCount(0);
  await expect(page.getByTestId('endgame-opponent')).toContainText('The Graegan');
  await expect(page.getByTestId('endgame-opponent-strength')).toHaveText('1700 · about 200 above you');
  await theme.click();
  await expect(page).toHaveURL(/[?&]theme=queenMate/);
  await expect(page.getByRole('heading', { name: 'Queen checkmate' })).toBeVisible();
  await expect(page.getByTestId('theme-lesson')).toBeVisible();
  await expect(page.getByTestId('theme-practice')).toBeVisible();
  const card = page.getByTestId('theme-own').getByTestId('endgame-card');
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId('endgame-goal-pill')).toHaveText('Win it');
  await expect(card).toContainText('vs rival');
  await expect(card.locator('cg-board')).toBeVisible();
  await card.click();

  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it');
  await expect(page.getByTestId('endgame-goal')).toContainText('Checkmate The Graegan');
  // Only the goal, the bot (until the first move) and the status: no context lines, no chances bar.
  await expect(page.getByTestId('endgame-context')).toHaveCount(0);
  await expect(page.getByTestId('your-chances')).toHaveCount(0);
  await expect(page.getByTestId('playout-status')).toHaveText('Your move');
  await expect(page.getByTestId('endgame-title')).toHaveText('Endgames');
  await expect(page.getByTestId('endgame-counter')).toHaveCount(0);
  await waitForSolving(page);

  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });
  await expect(page.getByTestId('playout-detail')).toHaveText('checkmate in 1 move');
  await expect(page.getByTestId('mastery-line')).toHaveText('Comes back in 3 days');

  // The primary action returns to the list (Space does the same).
  await page.getByRole('button', { name: 'Return to list (Space)' }).click();
  // Back to where the visit began, the full list (walkthrough F9).
  await expect(page).toHaveURL(/\/endgames$/);
  await expect(theme).toHaveCount(1);
});

// White Rb1+Ke1 vs black Ra8+Ke8: dead draw, but Rb8+?? drops the rook to Rxb8.
const RR_DRAW = 'r3k3/8/8/8/8/8/8/1R2K3 w - - 0 40';

const DRAW_SCENARIO = {
  ...SCENARIO,
  id: 's2',
  start_fen: RR_DRAW,
  deserved_result: 'draw',
  actual_result: 'loss',
};

test('a slip ends in one sentence whose two moves show on the board, then Retry or Next', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [DRAW_SCENARIO] });
  await page.goto('/endgames');

  await openOwn(page);

  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: hold the draw');

  // The hint button is present for the whole play-out — including while the
  // position is still loading or the opponent is thinking (it disables, it
  // never disappears).
  await expect(page.getByRole('button', { name: 'Hint 1 of 2' })).toBeVisible();
  await waitForSolving(page);

  // Two-level hint, like the tactics trainer.
  await page.getByRole('button', { name: 'Hint 1 of 2' }).click();
  await expect(page.getByRole('button', { name: 'Hint 2 of 2' })).toBeVisible();

  // Rb8+?? — hangs the rook; the eval judge calls the slip.
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 8 });
  // A failed hold is a loss, told in one sentence.
  await expect(page.getByTestId('playout-verdict')).toHaveText('Lost', { timeout: 60_000 });
  const sentence = page.getByTestId('slip-sentence');
  await expect(sentence).toHaveText(/^Rb8\+ gives up the draw\. \S+ holds\.$/);
  // No eval strings, no line tables, no logging, no restart.
  await expect(page.getByTestId('slip-eval')).toHaveCount(0);
  await expect(page.getByText('Why the draw is gone')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add to training queue' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Restart play-out' })).toHaveCount(0);

  // The played move shows the reply that punishes it; the engine move shows what held.
  const played = page.getByTestId('slip-played');
  const best = page.getByTestId('slip-best');
  await played.click();
  await expect(played).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('cg-container svg.cg-shapes g')).not.toHaveCount(0);
  await best.click();
  await expect(best).toHaveAttribute('aria-pressed', 'true');
  await expect(played).toHaveAttribute('aria-pressed', 'false');
  // A second click puts the play-out's board back.
  await best.click();
  await expect(best).toHaveAttribute('aria-pressed', 'false');

  await expect(page.getByTestId('playout-retry')).toHaveText(/Retry from the mistake/);
  // Next with nothing else due goes back to where the visit began (walkthrough F9).
  await page.getByTestId('playout-next').click();
  await expect(page.getByTestId('endgames-own')).toBeVisible();
});

test('the dashboard summarizes dropped endgames and links to the trainer', async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [SCENARIO, { ...DRAW_SCENARIO, status: 'passed' }],
  });
  await page.goto('/dashboard');

  // The row says what's still there to take back; open, it splits wins and draws.
  const row = page.getByTestId('row-endgames');
  await expect(row).toContainText('1 win to take back', { timeout: 30_000 });
  await page.getByTestId('row-endgames-toggle').click();
  await expect(row.getByText('Missed wins')).toBeVisible();
  await expect(row.getByText('Missed draws')).toBeVisible();
  await expect(row).toContainText('1 of 2');

  await row.getByRole('button', { name: 'Practice endgames' }).click();
  await expect(page).toHaveURL(/\/endgames\?theme=/);
});

test('back from a play-out opened from the dashboard goes back to the dashboard (walkthrough F9)', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO, { ...DRAW_SCENARIO, status: 'passed' }] });
  await page.goto('/dashboard');
  await page.getByTestId('row-endgames-toggle').click({ timeout: 30_000 });
  await page.getByTestId('row-endgames').getByRole('button', { name: 'Practice endgames' }).click();
  await expect(page).toHaveURL(/\/endgames\?theme=/);
  await page.getByTestId('theme-own').getByTestId('endgame-card').first().click({ timeout: 30_000 });
  await expect(page.getByTestId('endgame-title')).toBeVisible();
  await page.getByTestId('endgame-menu').click();
  await page.getByTestId('endgame-menu-back').click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test('back from a play-out opened on the full list goes to the full list, not the category (walkthrough F9)', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO, DRAW_SCENARIO] });
  await page.goto('/endgames');
  await openOwn(page);
  await expect(page.getByTestId('endgame-title')).toBeVisible();
  await page.getByTestId('endgame-menu').click();
  await page.getByTestId('endgame-menu-back').click();
  await expect(page).toHaveURL(/\/endgames$/);
  await expect(page.getByTestId('endgames-own')).toBeVisible();
});

// Rook + pawn each: not textbook-drawn material, so the play-out keeps going.
const RP_DRAW = 'r3k3/p7/8/8/8/8/P7/1R2K3 w - - 0 40';

// White Rb1 + Kd1 vs Ra8 + Ke8 + a pawn on b2: Kc2 is quiet and level; Rxb2
// leaves rook vs rook, a textbook draw the judge accepts at once.
const PAWN_ON_B2 = 'r3k3/8/8/8/8/8/1p6/1R1K4 w - - 0 40';

test("an ending's lesson leads straight into practicing it, and is ticked afterwards", async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO, DRAW_SCENARIO] });
  await page.goto('/endgames');
  const own = page.getByTestId('endgames-own').getByTestId('endgame-theme');
  await expect(own).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByTestId('endgames-practice')).toContainText('Lucena position');

  await page.goto('/endgames/lesson/kingLeads');
  await expect(page.getByTestId('course-message')).toBeVisible({ timeout: 30_000 });
  // Our own words: no quote marks, no speaker.
  await expect(page.getByTestId('course-quote')).toHaveCount(0);

  // The end of a lesson sends you on with the position to practice.
  await page.evaluate(() => {
    history.replaceState({ usr: { practice: 'lucena' }, key: 'x', idx: 0 }, '', '/endgames?theme=lucena');
  });
  await page.reload();
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it', { timeout: 30_000 });
});

test('take-back rewinds the user move and the bot reply', async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [{ ...DRAW_SCENARIO, id: 's3', start_fen: PAWN_ON_B2 }],
  });
  await page.goto('/endgames');

  await openOwn(page);
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: hold the draw');

  const takeBack = page.getByRole('button', { name: 'Take back' });
  await expect(takeBack).toBeDisabled();
  await waitForSolving(page);

  // The bot can be changed until the first move, then the button goes.
  await expect(page.getByTestId('endgame-opponent')).toBeVisible();
  // Kc2 — quiet and level; the judge passes it and the bot replies.
  await dragMove(page, { file: 3, rank: 1 }, { file: 2, rank: 2 });
  await expect(page.getByTestId('endgame-opponent')).toHaveCount(0);
  await expect(takeBack).toBeEnabled();
  await expect(page.getByTestId('playout-status')).toHaveText('Your move', { timeout: 60_000 });
  await expect(page.locator('cg-board square.last-move')).toHaveCount(2);

  await takeBack.click();
  await expect(takeBack).toBeDisabled();
  // One press acts and says so; a disabled Take back looks disabled (audit 3.13).
  await expect(page.getByTestId('playout-tookback-flash')).toHaveText('Move taken back');
  await expect(takeBack).toHaveCSS('opacity', '0.4');
  await expect(page.locator('cg-board square.last-move')).toHaveCount(0);
});

test('stalemating a win reads Draw; Space retries from the mistake and mate wins', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO] });
  await page.goto('/endgames');

  await openOwn(page);
  await waitForSolving(page);

  // Qg6?? — stalemate, forfeits the win.
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 6 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Draw', { timeout: 60_000 });
  await expect(page.getByTestId('slip-sentence')).toHaveText('Qg6 gives up the win. Qg7# wins.');

  // Space retries from the mistake (even with a move button focused), and the mate still passes.
  await page.getByTestId('slip-best').click();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playout-verdict')).toHaveCount(0);
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });
  await expect(page.getByTestId('playout-detail')).toHaveText('checkmate in 1 move');
});

test('the play-out panel never scrolls sideways on a phone, even with a long bot name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [DRAW_SCENARIO],
    rpc: {
      // The default rival, the Graegan (walkthrough P11), at 1800 + 200.
      'bots.progress': () => ({
        progress: [],
        beaten: [],
        story: { rating: { rating: 1800, platform: 'lichess', category: 'blitz', siteRating: 1800 }, selfRating: null, dealAcceptedAt: null, solved: 0 },
      }),
    },
  });
  await page.goto('/endgames');
  await openOwn(page);
  await expect(page.getByTestId('endgame-opponent')).toBeVisible();
  await expect(page.getByTestId('endgame-goal')).toContainText('The Graegan');
  const overflow = await page.evaluate(() => {
    const aside = document.querySelector('aside.card') as HTMLElement;
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      panel: aside.scrollWidth - aside.clientWidth,
    };
  });
  expect(overflow).toEqual({ page: 0, panel: 0 });
});

// The owner's report: from the plan, the play-out opened with the king in
// check and the board would not move (no hint, clock stopped). The plan run
// starts the play-out from an effect; StrictMode's unmount cleanup reset the
// shared store right after, and the run never started twice.
// White: Kb1 (checked by Ra1), Rc6, Rh8, pawns b3 d4 e5 f4 g3. Black: Ra8,
// Ra1, Nf8, Kf7, pawns d5 e6 f5. White to move.
const IN_CHECK = 'r4n1R/5k2/2R1p3/3pPp2/3P1P2/1P4P1/8/rK6 w - - 0 40';

test('a plan run from the dashboard opens a live play-out, even in check', async ({ page }) => {
  await skipIntro(page);
  await stubApp(page, {
    profile: { ...PROFILE, commitment_level: 'custom', daily_positions_goal: 1, daily_games_goal: 0 },
    games: [{ ...GAME, opponent: 'mdimnn' }],
    endgameScenarios: [{ ...SCENARIO, start_fen: IN_CHECK, deserved_result: 'draw', next_drill_at: PAST }],
  });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-endgames').getByRole('button').first().click();
  await expect(page).toHaveURL(/\/endgames$/);
  await openOwn(page);

  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: hold the draw');
  await expect(page.getByTestId('endgame-counter')).toHaveText('2 left');
  await expect(page.getByTestId('playout-status')).toHaveText('Your move');
  await expect(page.getByRole('button', { name: /Hint/i })).toBeVisible();

  // Kb2 gets out of check, and the play-out takes the move.
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 2 });
  await expect(page.getByRole('button', { name: 'Take back' })).toBeEnabled({ timeout: 30_000 });
});

test('a scenario the user cannot move in says so instead of a dead board', async ({ page }) => {
  // Black to move, but the scenario says the user plays White.
  const wrongSide = IN_CHECK.replace(' w ', ' b ');
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [{ ...SCENARIO, start_fen: wrongSide, deserved_result: 'draw' }],
  });
  await page.goto('/endgames');
  await openOwn(page);

  await expect(page.getByTestId('playout-unplayable')).toHaveText("This position can't be played out.");
  await page.getByRole('button', { name: 'Return to list' }).click();
  // Back to where the visit began, the full list (walkthrough F9).
  await expect(page.getByTestId('endgames-own')).toBeVisible();
});

test("the plan's Endgames step plays the picked ending and hands off to the next step", async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [SCENARIO],
    // One endgame a day, then one game.
    profile: { daily_games_goal: 1, daily_plan: { order: ['endgames', 'play'], endgames: 1 } },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-endgames-open').click();

  await expect(page).toHaveURL(/\/endgames$/);
  await openOwn(page);
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it', { timeout: 30_000 });
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });

  // Play is the last step: the bot ladder, on a tap, never an automatic jump.
  await expect(page.getByTestId('plan-run-go')).toHaveText('Play a game');
  await page.getByTestId('plan-run-go').click();
  await expect(page).toHaveURL(/\/play$/);
});

test('a scenario that is not due says so and shows its due date; the menu has no snooze', async ({ page }) => {
  const dueAt = new Date(Date.now() + 5 * 86_400_000);
  const row = { ...SCENARIO, cycle_number: 2, times_correct: 2, times_attempted: 2, next_drill_at: dueAt.toISOString() };
  await skipIntro(page);
  const rec = await stubApp(page, {
    profile: PROFILE,
    blunders: [],
    endgameScenarios: [row],
    games: [GAME],
  });
  await page.goto('/endgames');
  const dueLabel = dueAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  // Nothing due: the row says when the next one comes back and offers practice.
  await expect(page.getByTestId('endgames-due')).toContainText('Due today: 0', { timeout: 30_000 });
  await expect(page.getByTestId('endgames-due-next')).toHaveText(`Next: Queen endgame vs rival · back on ${dueLabel}`);

  await openOwn(page);
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it');

  // Snooze is gone (2026-12-16): the ⋯ menu only goes back or analyzes.
  await page.getByTestId('endgame-menu').click();
  await expect(page.getByTestId('endgame-menu-back')).toBeVisible();
  await expect(page.getByTestId('snooze-30')).toHaveCount(0);
  await page.getByTestId('endgame-menu-back').click();
  await expect(page.getByTestId('endgames-own')).toBeVisible();
  expect(rec.callsTo('endgameScenarios.updateSr')).toHaveLength(0);
});

test('finishing a scenario before it is due is practice: the ladder stays put', async ({ page }) => {
  const dueAt = new Date(Date.now() + 5 * 86_400_000);
  const row = { ...SCENARIO, cycle_number: 2, times_correct: 2, times_attempted: 2, next_drill_at: dueAt.toISOString() };
  await skipIntro(page);
  const rec = await stubApp(page, { profile: PROFILE, blunders: [], endgameScenarios: [row], games: [GAME] });
  await page.goto('/endgames');
  await openOwn(page);
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });

  const dueLabel = dueAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  await expect(page.getByTestId('sr-practice')).toHaveText(`Practice. Mastery moves when it's due on ${dueLabel}.`);
  const write = await rec.waitFor('endgameScenarios.updateSr');
  expect(write.args.patch).toMatchObject({ cycle_number: 2, times_correct: 2, next_drill_at: dueAt.toISOString() });
});

test('the tab opens on the list; the first play-out ever shows a one-time bubble', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO], intro: true });
  await page.goto('/endgames');
  await page.getByTestId('endgames-own').getByTestId('endgame-theme').click({ timeout: 30_000 });
  const own = page.getByTestId('theme-own').getByTestId('endgame-card');
  await expect(own).toHaveCount(1);
  await expect(page.getByTestId('endgames-intro')).toHaveCount(0);
  await own.click();

  const bubble = page.getByTestId('endgames-intro');
  await expect(bubble).toContainText('Play it out against a bot rated about 200 above you.');
  await expect(bubble).toContainText('First time only');
  await page.getByRole('button', { name: 'Play it out' }).click();
  await expect(bubble).toHaveCount(0);
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });

  // Once per user.
  await page.reload();
  await own.click({ timeout: 30_000 });
  await expect(page.getByTestId('endgame-goal')).toBeVisible();
  await expect(page.getByTestId('endgames-intro')).toHaveCount(0);
});

test('practice endgames work with no games at all and save on their own ladder', async ({ page }) => {
  await skipIntro(page);
  const rec = await stubApp(page, { profile: PROFILE, blunders: [], endgameScenarios: [], games: [] });
  await page.goto('/endgames');
  const practice = page.getByTestId('endgames-practice');
  await expect(practice).toContainText('Queen checkmate', { timeout: 30_000 });
  // Queen against a pawn: throwing the queen away (Qd4xd2+?? Kxd2) ends it.
  await practice.getByTestId('endgame-theme').filter({ hasText: 'Queen against a pawn' }).click();
  await page.getByTestId('theme-practice').click();
  await waitForSolving(page);
  await dragMove(page, { file: 3, rank: 4 }, { file: 3, rank: 2 });
  const write = await rec.waitFor('endgamePractice.updateSr');
  expect(write.args.positionId).toBe('queenVsPawn');
  expect(write.args.patch).toMatchObject({ status: 'failed', attempts: 1, cycle_number: 0, last_drill_failed: true });
  expect(rec.callsTo('endgameScenarios.updateSr')).toHaveLength(0);
});

test('the opponent defaults to you + 200 and a picked villain is remembered', async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [SCENARIO],
    rpc: {
      'bots.progress': () => ({
        progress: [],
        beaten: [],
        story: { rating: { rating: 1000, platform: 'lichess', category: 'blitz', siteRating: 1000 }, selfRating: null, dealAcceptedAt: null, solved: 0 },
      }),
    },
  });
  await page.goto('/endgames');
  const opponent = page.getByTestId('endgame-opponent');
  await expect(opponent).toHaveAttribute('data-opponent', 'graegan', { timeout: 30_000 });

  // Everyone is in the window, the ladder locks don't apply: Stockfish, 8 villains, 10 challengers.
  await opponent.click();
  const dialog = page.getByTestId('opponent-dialog');
  await expect(dialog.locator('li button')).toHaveCount(19);
  await expect(dialog.getByTestId('opponent-graegan')).toContainText('Suggested for you');
  await expect(dialog.getByTestId('opponent-two-knights')).toContainText('Flips a coin');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // It can still be changed on the board, until the first move.
  await openOwn(page);
  await opponent.click();
  await dialog.getByTestId('opponent-two-knights').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('endgame-goal')).toContainText('Checkmate Two Knights');

  await page.goto('/endgames');
  await expect(opponent).toHaveAttribute('data-opponent', 'two-knights', { timeout: 30_000 });
  await opponent.click();
  await dialog.getByTestId('opponent-stockfish').click();
  await expect(opponent).toContainText('full strength');
});

test("the plan's endgame step lets you choose the ending first", async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO] });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-endgames-open').click();
  await expect(page.getByRole('heading', { name: 'Choose an ending' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('endgames-choose-count')).toHaveText("Today's workout: 0 of 2 endgames");
  await expect(page.locator('cg-board')).not.toHaveCount(0);
  await openOwn(page);
  // The picked one, then another of the same kind.
  await expect(page.getByTestId('endgame-counter')).toHaveText('2 left');
});

test('the list says how your level endings went', async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [{ ...SCENARIO, start_fen: '8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 40' }],
    rpc: {
      'stats.gameRows': () =>
        [...'LLLLLLLLWWWDDDD'].map((r, i) => ({
          id: `r${i}`, platform: 'lichess', user_color: 'white', endgame: 'rook:level',
          result: r === 'L' ? '0-1' : r === 'W' ? '1-0' : '1/2-1/2',
        })),
    },
  });
  await page.goto('/endgames');
  const theme = page.getByTestId('endgames-own').getByTestId('endgame-theme');
  await expect(theme).toContainText('Rook endgames', { timeout: 30_000 });
  await expect(theme.getByTestId('endgame-fact')).toHaveText('You lose 53% of level rook endgames (8 of 15).');
  await theme.click();
  // The named rook endings are one tap away.
  await expect(page.getByTestId('theme-related')).toContainText('Lucena position');
});

test('take back while the bot is thinking: the reply never lands, and the play-out is practice', async ({ page }) => {
  // Hold the bot's net so its reply stays in flight.
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  await page.route('**/maia/*.onnx', async (route) => {
    await released;
    await route.continue();
  });
  const rec = await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [{ ...DRAW_SCENARIO, id: 's4', start_fen: PAWN_ON_B2 }],
  });
  await page.goto('/endgames');
  await openOwn(page);
  await waitForSolving(page);

  // Kc2: the judge passes it, then the bot thinks (its net is held).
  await dragMove(page, { file: 3, rank: 1 }, { file: 2, rank: 2 });
  const status = page.getByTestId('playout-status');
  await expect(status).toHaveText('The Graegan is thinking…');
  // Past the judge's budget: the bot is the one thinking now.
  await page.waitForTimeout(3_000);
  await expect(status).toHaveText('The Graegan is thinking…');

  const takeBack = page.getByRole('button', { name: 'Take back' });
  await takeBack.click();
  await expect(status).toHaveText('Your move');
  await expect(takeBack).toBeDisabled();
  await expect(page.locator('cg-board square.last-move')).toHaveCount(0);

  // The held reply arrives and is ignored.
  release();
  await page.waitForTimeout(3_000);
  await expect(status).toHaveText('Your move');
  await expect(page.locator('cg-board square.last-move')).toHaveCount(0);

  // Rxb2: rook vs rook, held. With a take-back it is practice.
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 2 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Held', { timeout: 60_000 });
  await expect(page.getByTestId('playout-tookback')).toHaveText(
    'You took back a move, so this one counts as practice.',
  );
  const write = await rec.waitFor('endgameScenarios.updateSr');
  expect(write.args.patch).toMatchObject({ status: 'pending', cycle_number: 0, times_correct: 0 });
});

test("a mate the lesson didn't write down finishes the lesson as the player's own move", async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO] });
  await page.goto('/endgames/lesson/queenMate');
  await expect(page.getByTestId('course-message')).toBeVisible({ timeout: 30_000 });
  const board = page.locator('cg-board');
  const yourMove = page.locator('[data-your-move]');
  /** Click-click move on a white-side board (file 0 = a). */
  let solved = 0;
  const play = async (from: [number, number], to: [number, number]) => {
    await expect(page.getByRole('img', { name: new RegExp(`^${solved} solved`) })).toBeVisible({ timeout: 15_000 });
    await expect(yourMove).toBeVisible({ timeout: 15_000 });
    solved += 1;
    await board.scrollIntoViewIfNeeded();
    const box = (await board.boundingBox())!;
    const sq = box.width / 8;
    const at = ([f, r]: [number, number]) => ({ x: box.x + sq * f + sq / 2, y: box.y + sq * (8 - r) + sq / 2 });
    await page.mouse.click(at(from).x, at(from).y);
    await page.mouse.click(at(to).x, at(to).y);
  };
  // 1.Qd7 Ke4 2.Ke2 Ke5 3.Ke3 Kf6 4.Kf4 Kg6 5.Qe7 Kh6 6.Kf5 Kh5, then 7.Qg5# (the lesson plays 7.Qh7#).
  await play([3, 1], [3, 7]);
  await play([4, 1], [4, 2]);
  await play([4, 2], [4, 3]);
  await play([4, 3], [5, 4]);
  await play([3, 7], [4, 7]);
  await play([5, 4], [5, 5]);
  await play([4, 7], [6, 5]);
  await expect(page.getByRole('img', { name: /^7 solved, 0 missed/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('course-next')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Not this one')).toHaveCount(0);
  await expect(page.locator('cg-board square.last-move')).toHaveCount(2);
});
