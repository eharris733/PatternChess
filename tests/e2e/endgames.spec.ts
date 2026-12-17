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
  await expect(page.getByRole('heading', { name: 'Endgames you let slip' })).toBeVisible({ timeout: 30_000 });
  const card = page.getByTestId('endgame-card');
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId('endgame-goal-pill')).toHaveText('Win it');
  await expect(card).toContainText('Queen endgame');
  await expect(card).toContainText('from your game vs rival');
  await expect(card.locator('cg-board')).toBeVisible();
  // Due today, in its own row, with the bot it's played against (no rating: 1500 + 200 → 1800).
  await expect(page.getByTestId('endgames-due')).toContainText('Due today: 1');
  await expect(page.getByTestId('endgames-due-next')).toHaveText('Queen endgame vs rival · against Smothered Mate (1800)');
  await card.getByRole('button', { name: 'Play', exact: true }).click();

  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it');
  await expect(page.getByTestId('endgame-goal')).toContainText('Checkmate Smothered Mate');
  // Only the goal, the bot (until the first move) and the status: no context lines, no chances bar.
  await expect(page.getByTestId('endgame-context')).toHaveCount(0);
  await expect(page.getByTestId('your-chances')).toHaveCount(0);
  await expect(page.getByTestId('playout-status')).toHaveText('Your move');
  await expect(page.getByTestId('endgame-counter')).toHaveText('Endgames');
  await waitForSolving(page);

  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });
  await expect(page.getByTestId('playout-detail')).toHaveText('checkmate in 1 move');
  await expect(page.getByTestId('playout-comes-back')).toHaveText('It comes back in 3 days.');

  // The primary action returns to the list (Space does the same).
  await page.getByRole('button', { name: 'Return to list (Space)' }).click();
  await expect(page.getByTestId('endgame-card')).toHaveCount(1);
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

  await expect(page.getByTestId('endgame-card').getByTestId('endgame-goal-pill')).toHaveText('Hold the draw', {
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: hold the draw');

  // The hint button is present for the whole play-out — including while the
  // position is still loading or the opponent is thinking (it disables, it
  // never disappears).
  await expect(page.getByRole('button', { name: 'Hint' })).toBeVisible();
  await waitForSolving(page);

  // Two-level hint, like the tactics trainer.
  await page.getByRole('button', { name: 'Hint' }).click();
  await expect(page.getByRole('button', { name: 'Show move' })).toBeVisible();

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
  // Next with nothing else due goes back to the list.
  await page.getByTestId('playout-next').click();
  await expect(page.getByTestId('endgame-card')).toHaveCount(1);
});

test('the dashboard summarizes dropped endgames and links to the trainer', async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [SCENARIO, { ...DRAW_SCENARIO, status: 'passed' }],
  });
  await page.goto('/vault?tab=stats');

  // Breakdown card: points at stake, per-group rescue progress, status counts.
  await expect(page.getByText('Dropped endgames')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('point waiting to be rescued')).toBeVisible();
  await expect(page.getByText('Missed wins')).toBeVisible();
  await expect(page.getByText('Missed draws')).toBeVisible();
  await expect(page.getByText('1 unplayed · 1 rescued')).toBeVisible();

  // CTA lands on the trainer list.
  await page.getByRole('button', { name: 'Play them out' }).click();
  await expect(page).toHaveURL(/\/endgames$/);
  await expect(page.getByTestId('endgame-card')).toHaveCount(2, { timeout: 30_000 });
});

// Rook + pawn each: not textbook-drawn material, so the play-out keeps going.
const RP_DRAW = 'r3k3/p7/8/8/8/8/P7/1R2K3 w - - 0 40';

// White Rb1 + Kd1 vs Ra8 + Ke8 + a pawn on b2: Kc2 is quiet and level; Rxb2
// leaves rook vs rook, a textbook draw the judge accepts at once.
const PAWN_ON_B2 = 'r3k3/8/8/8/8/8/1p6/1R1K4 w - - 0 40';

test('the endgames tab filters by endgame type and keeps it in the URL', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO, DRAW_SCENARIO] });
  await page.goto('/endgames');

  const types = page.getByRole('combobox', { name: 'Filter by endgame type' });
  const cards = page.getByTestId('endgame-card');
  await expect(types).toBeVisible({ timeout: 30_000 });
  await expect(types.locator('option')).toHaveText(['All types (2)', 'Rook endgames (1)', 'Queen endgames (1)']);
  await expect(cards).toHaveCount(2);
  // The old status chips and labels are gone.
  await expect(page.getByText('Holdable — lost')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Filter by status' })).toHaveCount(0);

  await types.selectOption('rook');
  await expect(page).toHaveURL(/[?&]type=rook\b/);
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Rook endgame');

  await types.selectOption('all');
  await expect(page).not.toHaveURL(/type=/);
  await expect(cards).toHaveCount(2);
});

test('take-back rewinds the user move and the bot reply', async ({ page }) => {
  await stubEndgameAuth(page, {
    blunders: [],
    scenarios: [{ ...DRAW_SCENARIO, id: 's3', start_fen: PAWN_ON_B2 }],
  });
  await page.goto('/endgames');

  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 30_000 });
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: hold the draw');

  const takeBack = page.getByRole('button', { name: 'Take back' });
  await expect(takeBack).toBeDisabled();
  await waitForSolving(page);

  // The bot can be changed until the first move, then the select goes.
  await expect(page.getByRole('combobox', { name: 'Opponent' })).toBeVisible();
  // Kc2 — quiet and level; the judge passes it and the bot replies.
  await dragMove(page, { file: 3, rank: 1 }, { file: 2, rank: 2 });
  await expect(page.getByRole('combobox', { name: 'Opponent' })).toHaveCount(0);
  await expect(takeBack).toBeEnabled();
  await expect(page.getByTestId('playout-status')).toHaveText('Your move', { timeout: 60_000 });
  await expect(page.locator('cg-board square.last-move')).toHaveCount(2);

  await takeBack.click();
  await expect(takeBack).toBeDisabled();
  await expect(page.locator('cg-board square.last-move')).toHaveCount(0);
});

test('stalemating a win reads Draw; Space retries from the mistake and mate wins', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO] });
  await page.goto('/endgames');

  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 30_000 });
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
      // 1800 + 200: The Clown with the Crown, the longest name on the roster.
      'bots.progress': () => ({
        progress: [],
        beaten: [],
        story: { rating: { rating: 1800, platform: 'lichess', category: 'blitz', siteRating: 1800 }, selfRating: null, dealAcceptedAt: null, solved: 0 },
      }),
    },
  });
  await page.goto('/endgames');
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 30_000 });
  await expect(page.getByRole('combobox', { name: 'Opponent' })).toBeVisible();
  await expect(page.getByTestId('endgame-goal')).toContainText('The Clown with the Crown');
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
  // From the dashboard the scenarios are already cached, so the run starts on
  // the first effect pass (the case that left the board dead).
  await page.getByTestId('plan-step-endgames').getByRole('button').first().click();
  await expect(page).toHaveURL(/\/endgames$/);

  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: hold the draw');
  await expect(page.getByTestId('endgame-counter')).toHaveText('Endgames · 1 of 1');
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
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  await expect(page.getByTestId('playout-unplayable')).toHaveText("This position can't be played out.");
  await page.getByRole('button', { name: 'Return to list' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test("the plan's Endgames step starts its play-out and hands off to the next step", async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [SCENARIO], profile: { daily_games_goal: 1 } });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  await page.goto('/dashboard');
  await page.getByTestId('plan-step-endgames-open').click();

  // No list in between: the step's play-out is already on the board.
  await expect(page).toHaveURL(/\/endgames$/);
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it', { timeout: 30_000 });
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });

  // Play is the last step: the bot ladder, on a tap, never an automatic jump.
  const next = page.getByTestId('complete-next');
  await expect(next).toContainText('Play 1 game');
  await expect(next.getByTestId('plan-run-countdown')).toHaveCount(0);
  await next.getByTestId('plan-run-go').click();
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

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it');

  // Snooze is gone (2026-12-16): the ⋯ menu only goes back or analyzes.
  await page.getByTestId('endgame-menu').click();
  await expect(page.getByTestId('endgame-menu-back')).toBeVisible();
  await expect(page.getByTestId('snooze-30')).toHaveCount(0);
  await page.getByTestId('endgame-menu-back').click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(rec.callsTo('endgameScenarios.updateSr')).toHaveLength(0);
});

test('finishing a scenario before it is due is practice: the ladder stays put', async ({ page }) => {
  const dueAt = new Date(Date.now() + 5 * 86_400_000);
  const row = { ...SCENARIO, cycle_number: 2, times_correct: 2, times_attempted: 2, next_drill_at: dueAt.toISOString() };
  await skipIntro(page);
  const rec = await stubApp(page, { profile: PROFILE, blunders: [], endgameScenarios: [row], games: [GAME] });
  await page.goto('/endgames');
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 30_000 });
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });

  const dueLabel = dueAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  await expect(page.getByTestId('sr-practice')).toHaveText(`Practice. Mastery moves when it's due on ${dueLabel}.`);
  const write = await rec.waitFor('endgameScenarios.updateSr');
  expect(write.args.patch).toMatchObject({ cycle_number: 2, times_correct: 2, next_drill_at: dueAt.toISOString() });
});

test('first visit: the easiest play-out starts by itself under a one-time bubble', async ({ page }) => {
  await stubEndgameAuth(page, { blunders: [], scenarios: [{ ...DRAW_SCENARIO, start_fen: RP_DRAW }, SCENARIO], intro: true });
  await page.goto('/endgames');

  // KQ vs K has the fewest pieces: it is on the board, no list in between.
  const bubble = page.getByTestId('endgames-intro');
  await expect(bubble).toBeVisible({ timeout: 30_000 });
  await expect(bubble).toContainText(
    'These are endgames from your games where you dropped points. Play them out against a bot rated about 200 above you.',
  );
  await expect(bubble).toContainText('First time only');
  await expect(page.getByTestId('endgame-goal')).toContainText('Goal: win it');

  await page.getByRole('button', { name: 'Play it out' }).click();
  await expect(bubble).toHaveCount(0);
  await waitForSolving(page);
  await dragMove(page, { file: 6, rank: 5 }, { file: 6, rank: 7 });
  await expect(page.getByTestId('playout-verdict')).toHaveText('Won', { timeout: 60_000 });

  // Once per user: the next visit opens on the list.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Endgames you let slip' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('endgames-intro')).toHaveCount(0);
  await expect(page.getByTestId('endgame-card')).toHaveCount(2);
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
  await expect(page.getByTestId('endgames-due-next')).toContainText('against The Rookler (1200)', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  const select = page.getByRole('combobox', { name: 'Opponent' });
  await expect(select).toHaveValue('rookler');
  await expect(select.locator('option:checked')).toHaveText('The Rookler (1200) · you + 200');
  // Every villain is open here, the ladder locks don't apply.
  await expect(select.locator('option')).toHaveCount(8);
  await select.selectOption('two-knights');
  await expect(page.getByTestId('endgame-goal')).toContainText('Checkmate Two Knights');

  await page.reload();
  await expect(page.getByTestId('endgames-due-next')).toContainText('against Two Knights (1400)', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Opponent' })).toHaveValue('two-knights');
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
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 30_000 });
  await waitForSolving(page);

  // Kc2: the judge passes it, then the bot thinks (its net is held).
  await dragMove(page, { file: 3, rank: 1 }, { file: 2, rank: 2 });
  const status = page.getByTestId('playout-status');
  await expect(status).toHaveText('Smothered Mate is thinking…');
  // Past the judge's budget: the bot is the one thinking now.
  await page.waitForTimeout(3_000);
  await expect(status).toHaveText('Smothered Mate is thinking…');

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
