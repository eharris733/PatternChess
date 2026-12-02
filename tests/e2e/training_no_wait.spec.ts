import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// A PostHog replay showed "Continue" leaving a loading board for ~14 s while
// the backend was slow (a `blunders.insert` from background sync analysis
// took 12 s), so the player pressed it twice. Moving to the next position must
// never wait on the network: the board comes from the blunder row, and the
// game's details (names, clocks) fill in when its read lands. A double press
// must not skip the position it lands on.

const PAST = new Date(Date.now() - 86_400_000).toISOString();

// Forced mate, as in training_sequence.spec.ts: the drill completes on exact
// stored-line matches, without the engine.
const LADDER_MATE = '7k/8/8/8/8/2q5/R7/1R5K w - - 0 1';

function blunder(id: string, gameId: string, fen: string) {
  return {
    id,
    game_id: gameId,
    fen,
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
  };
}

function game(id: string, opponent: string) {
  return {
    id,
    platform: 'pgn',
    username: 'tester',
    opponent,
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
}

// Same position, different string, so the queue holds two separate drills.
const B1 = blunder('b1', 'g1', LADDER_MATE);
const B2 = blunder('b2', 'g2', '7k/8/8/8/8/2q5/R7/1R5K w - - 1 1');
const G1 = game('g1', 'quickrival');
const G2 = game('g2', 'slowrival');

const SLOW_MS = 20_000;

async function dragMove(
  page: Page,
  from: { file: number; rank: number },
  to: { file: number; rank: number },
) {
  const board = page.locator('cg-board');
  await expect(board).toBeVisible();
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

test('a slow game read never holds the next position, and a double press skips nothing', async ({ page }) => {
  test.setTimeout(60_000);
  await stubApp(page, {
    profile: { reveal_before_solve: false, show_engine_evals: false },
    blunders: [B1, B2],
    games: [G1, G2],
    rpc: {
      // The second drill's game answers only after SLOW_MS (a backed-up D1).
      'games.get': async (a) => {
        if (a.id === 'g2') await new Promise((r) => setTimeout(r, SLOW_MS));
        return [G1, G2].find((g) => g.id === a.id) ?? null;
      },
    },
  });
  await page.goto('/training');
  await page.getByRole('button', { name: /Review \d+ positions?/ }).click();

  await expect(page.getByText('Move 1 of 2')).toBeVisible();
  await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 7 });
  await expect(page.getByText('Move 2 of 2')).toBeVisible();
  await dragMove(page, { file: 1, rank: 1 }, { file: 1, rank: 8 });
  await expect(page.getByText('Solution correct')).toBeVisible();

  // Double press: the first moves on, the second lands on the new drill.
  const started = Date.now();
  await page.getByRole('button', { name: /^Next/ }).first().dblclick();

  // The second drill is on the board long before its game arrives…
  await expect(page.getByText('Move 1 of 2')).toBeVisible({ timeout: 3_000 });
  expect(Date.now() - started).toBeLessThan(SLOW_MS / 2);
  // …and still there: the double press didn't skip it to the complete screen.
  await page.waitForTimeout(500);
  await expect(page.getByText('Move 1 of 2')).toBeVisible();
  await expect(page.getByText('Solution correct')).toHaveCount(0);
});
