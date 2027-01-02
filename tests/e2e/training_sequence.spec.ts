import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// Multi-move sequence drills: a blunder row with a stored solution_line whose
// tactic stays forcing (here: forced mate) makes the user play their side of
// the line move by move, with the opponent's replies auto-played.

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
};

const PAST = new Date(Date.now() - 86_400_000).toISOString();

// White has a forced ladder mate (1.Ra7 Kg8 2.Rb8#) but is otherwise lost —
// the black queen picks up a rook after any deviation, so a wrong second move
// genuinely grades as a blunder instead of passing the 5% accept rule.
const LADDER_MATE = '7k/8/8/8/8/2q5/R7/1R5K w - - 0 1';

function makeSequenceBlunder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    game_id: 'g1',
    fen: LADDER_MATE,
    move_number: 40,
    played_move: 'h1g1',
    correct_moves: [{ move: 'a2a7', eval: 9998 }],
    eval_before: 9998,
    eval_after: -200,
    eval_swing: 95,
    side_to_move: 'white',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'endgame',
    solution_line: { pv: ['a2a7', 'h8g8', 'b1b8'], playedPv: [], v: 1 },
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

// Motif counts come from the seeded rows via seededHandlers' stats.motifCounts
// (tagged = tactic rows with a solution line).
async function stubTrainingAuth(page: Page, blunders: Record<string, unknown>[]) {
  await stubApp(page, { profile: PROFILE, blunders, games: [GAME] });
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
  // White orientation: file index from a=0; rank r is (8 - r) rows from the top.
  const fromPx = { x: x + sq * from.file + sq / 2, y: y + sq * (8 - from.rank) + sq / 2 };
  const toPx = { x: x + sq * to.file + sq / 2, y: y + sq * (8 - to.rank) + sq / 2 };
  await page.mouse.move(fromPx.x, fromPx.y);
  await page.mouse.down();
  await page.mouse.move(toPx.x, toPx.y, { steps: 8 });
  await page.mouse.up();
}

test('a stored mate line drills as a two-move sequence', async ({ page }) => {
  await stubTrainingAuth(page, [makeSequenceBlunder()]);
  await page.goto('/training');

  await expect(page.getByText('White to play')).toBeVisible();
  await expect(page.getByText('Move 1 of 2')).toBeVisible();

  // 1.Ra7 — exact match, no engine involved.
  await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 7 });
  await expect(page.getByText('Correct — keep going')).toBeVisible();

  // The opponent's reply (…Kg8) auto-plays, then the second step is prompted.
  await expect(page.getByText('Move 2 of 2')).toBeVisible();

  // 2.Rb8# completes the drill.
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 8 });
  await expect(page.getByTestId('drill-solved')).toBeVisible();
});

test('a premove during the reply plays the next step as soon as it lands (walkthrough F6)', async ({ page }) => {
  await stubTrainingAuth(page, [makeSequenceBlunder()]);
  await page.goto('/training');
  await expect(page.getByText('Move 1 of 2')).toBeVisible();
  await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 7 }); // 1.Ra7
  // Straight away, while ...Kg8 is still coming: queue 2.Rb8#.
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 8 });
  await expect(page.getByTestId('drill-solved')).toBeVisible({ timeout: 10_000 });
});

test('a wrong move mid-sequence fails the drill', async ({ page }) => {
  await stubTrainingAuth(page, [makeSequenceBlunder()]);
  await page.goto('/training');

  await expect(page.getByText('Move 1 of 2')).toBeVisible();
  await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 7 });
  await expect(page.getByText('Move 2 of 2')).toBeVisible();

  // 2.Ra1?? hangs the rook to Qxa1 — the engine grades it a real fail.
  await dragMove(page, { file: 0, rank: 7 }, { file: 0, rank: 1 });
  await expect(page.getByText(/That's a (blunder|mistake|inaccuracy)|Incorrect/)).toBeVisible({
    timeout: 60_000,
  });

  // A miss holds until Try again on the board (walkthrough F4), then goes back to the start; no requeue.
  await expect(page.getByTestId('drill-try-again')).toHaveCount(0);
  await page.getByTestId('drill-slide-back').click();
  await expect(page.getByText('Move 1 of 2')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('drill-tries')).toHaveAttribute('data-used', '1');
  // The retry solves it; it was already counted, so it doesn't climb.
  await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 7 });
  await expect(page.getByText('Move 2 of 2')).toBeVisible();
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 8 });
  await expect(page.getByTestId('drill-solved')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a miss slides back under the thumb after one tap, with no result bar to dismiss', async ({ page }) => {
    await stubTrainingAuth(page, [makeSequenceBlunder()]);
    await page.goto('/training');

    await expect(page.getByText('Move 1 of 2')).toBeVisible();
    await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 7 });
    await expect(page.getByText('Move 2 of 2')).toBeVisible();
    await dragMove(page, { file: 0, rank: 7 }, { file: 0, rank: 1 });

    await expect(page.getByTestId('drill-miss')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('drill-slide-back').click();
    await expect(page.getByText('Move 1 of 2')).toBeVisible({ timeout: 10_000 });
  });
});

test('the Tactics row surfaces recurring weaknesses and drills them on click', async ({ page }) => {
  // Enough tagged rows (≥10) for the card's minimum, forks in the majority.
  const rows = Array.from({ length: 12 }, (_, i) =>
    makeSequenceBlunder({
      id: `b${i}`,
      fen: `7k/8/8/8/8/2q5/R7/1R5K w - - ${i} 1`,
      motifs: i < 8 ? ['missedFork'] : ['allowedMate', 'backRankWeakness'],
    }),
  );
  await stubTrainingAuth(page, rows);
  await page.goto('/dashboard');

  await page.getByTestId('row-tactics-toggle').click();
  const card = page.getByTestId('row-tactics-detail');
  await expect(card.getByText('Missed fork')).toBeVisible();
  await expect(card.getByText('Allowed mate')).toBeVisible();

  // Click-through lands on training with the motif filter chip active.
  await card.getByText('Missed fork').click();
  await expect(page).toHaveURL(/\/training/);
  await expect(page.getByText(/Missed fork · \d+ position/)).toBeVisible();
});

test('a legacy row without a solution line stays a single-move drill', async ({ page }) => {
  const legacy = makeSequenceBlunder({
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    move_number: 1,
    played_move: 'f2f3',
    correct_moves: [{ move: 'd2d4', eval: 30 }],
    eval_before: 20,
    eval_after: 150,
    eval_swing: 17,
    phase: 'opening',
    solution_line: null,
  });
  await stubTrainingAuth(page, [legacy]);
  await page.goto('/training');

  await expect(page.getByText('White to play')).toBeVisible();
  await expect(page.getByText(/Move 1 of/)).toHaveCount(0);

  await dragMove(page, { file: 3, rank: 2 }, { file: 3, rank: 4 });
  await expect(page.getByTestId('drill-solved')).toBeVisible();
});

test('a Black-to-move drill prompts Black, on a board turned for Black', async ({ page }) => {
  // LADDER_MATE with the colours swapped: 1...Ra2 Kg1 2...Rb1#.
  const black = makeSequenceBlunder({
    fen: '1r5k/r7/2Q5/8/8/8/8/7K b - - 0 1',
    played_move: 'h8g8',
    correct_moves: [{ move: 'a7a2', eval: 9998 }],
    side_to_move: 'black',
    solution_line: { pv: ['a7a2', 'h1g1', 'b8b1'], playedPv: [], v: 1 },
  });
  await stubTrainingAuth(page, [black]);
  await page.goto('/training');

  // The session's first position says what to do until the first move.
  await expect(page.getByTestId('drill-prompt')).toHaveText('Black to play: find the best move');
  await expect(page.locator('.cg-wrap.orientation-black')).toBeVisible();

  // Black orientation: files run h..a left to right, rank 1 is the top row.
  const flip = (sq: { file: number; rank: number }) => ({ file: 7 - sq.file, rank: 9 - sq.rank });
  await dragMove(page, flip({ file: 0, rank: 7 }), flip({ file: 0, rank: 2 }));
  await expect(page.getByText('Correct — keep going')).toBeVisible();
  await expect(page.getByText('Move 2 of 2')).toBeVisible();
  await expect(page.getByTestId('drill-prompt')).toHaveText('Black to play');

  await dragMove(page, flip({ file: 1, rank: 8 }), flip({ file: 1, rank: 1 }));
  await expect(page.getByTestId('drill-solved')).toBeVisible();
});
