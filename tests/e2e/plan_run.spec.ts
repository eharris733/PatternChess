import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// "Start today's plan" runs the whole plan: Train stops at the day's goal,
// the "Next in today's plan" card counts down to Openings by itself, and
// "Stay here" ends the run on the usual summary.

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const FREE_QUEEN = '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1';

function tactic(id: string) {
  return {
    id,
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
  };
}

const OPENING = {
  id: 'o1',
  game_id: 'g1',
  kind: 'opening',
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
  drill_data: {
    openingFamily: "King's Pawn Game",
    openingName: "King's Pawn Game: Wayward Queen Attack",
    theoryMoves: [{ uci: 'g1f3', san: 'Nf3', games: 900, share: 80, moverWinPct: 38, tier: 'otb' }],
    positionGames: 1100,
    source: 'book',
    v: 2,
  },
};

const GAME = {
  id: 'g1',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 *',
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
  clock_per_ply: null,
  total_plies: 6,
  parsed_metadata_at: null,
};

async function stub(page: Page) {
  const blunders: Record<string, unknown>[] = [tactic('t1'), tactic('t2'), tactic('t3'), { ...OPENING }];
  const sessions: Record<string, unknown>[] = [];
  const rec = await stubApp(page, {
    profile: {
      lichess_username: 'tester',
      commitment_level: 'custom',
      daily_positions_goal: 2,
      daily_games_goal: 0,
      autoplay_refutation: false,
    },
    blunders,
    games: [GAME],
    sessions,
    rpc: {
      'supporters.mine': () => ({
        status: 'active',
        current_period_end: null,
        cancel_at_period_end: false,
        first_supported_at: new Date().toISOString(),
      }),
      // Today's two endgames (practice ones) are already played.
      'endgamePractice.list': () =>
        ['lucena', 'philidor'].map((position_id) => ({ position_id, status: 'passed', attempts: 1, last_played_at: new Date().toISOString() })),
      'blunders.updateAfterDrill': (a) => {
        const row = blunders.find((b) => b.id === a.id);
        if (row) Object.assign(row, a.patch ?? {});
        return null;
      },
      // The session row counts toward today's goal, like the real server.
      'sessions.create': (a) => {
        const row = {
          id: `s${sessions.length + 1}`,
          user_id: 'e2e-user',
          started_at: new Date().toISOString(),
          ended_at: null,
          local_date: a.localDate,
          blunders_attempted: 0,
          blunders_correct: 0,
          cycles_completed: 0,
        };
        sessions.push(row);
        return row;
      },
      'sessions.update': (a) => {
        const row = sessions.find((s) => s.id === a.id);
        if (row) Object.assign(row, a.patch ?? {});
        return null;
      },
    },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
    localStorage.removeItem('pc:plan-done-shown');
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
  await page.mouse.move(x + sq * from.file + sq / 2, y + sq * (8 - from.rank) + sq / 2);
  await page.mouse.down();
  await page.mouse.move(x + sq * to.file + sq / 2, y + sq * (8 - to.rank) + sq / 2, { steps: 8 });
  await page.mouse.up();
}

async function solveFreeQueen(page: Page) {
  await expect(page.getByText('White to play')).toBeVisible();
  await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 }); // gxh5
  await expect(page.getByTestId('drill-solved')).toBeVisible();
  await page.keyboard.press('Space');
}

test('Start today\'s plan stops Train at the goal, then a tap starts openings', async ({ page }) => {
  await stub(page);
  await page.goto('/dashboard');
  await page.getByTestId('plan-start').click();
  await expect(page).toHaveURL(/\/training$/);

  // Three positions are due, but the goal is two: the run stops at two.
  await solveFreeQueen(page);
  await solveFreeQueen(page);

  // No countdown (review round 2): the next step starts on a tap.
  await expect(page.getByTestId('complete-headline')).toHaveText('2 positions trained');
  // No summary sentence (walkthrough P9).
  await expect(page.getByTestId('complete-progress')).toHaveCount(0);
  await expect(page.getByTestId('plan-run-go')).toHaveText('Start openings');
  await page.getByTestId('plan-run-go').click();
  await expect(page.getByTestId('training-focus-banner')).toContainText('Opening reviews', { timeout: 6_000 });
  await page.getByTestId('skip-intro').click();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play');
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 }); // Nf3
  await expect(page.getByTestId('opening-verdict')).toContainText('Book move');
  await page.keyboard.press('Space');

  // Endgames are done and Play is off: the plan is done.
  const done = page.getByTestId('training-complete');
  await expect(done.getByRole('heading', { name: "Today's workout: done" })).toBeVisible();
});

test('the hand-off never moves on by itself', async ({ page }) => {
  await stub(page);
  await page.goto('/dashboard');
  await page.getByTestId('plan-start').click();
  await solveFreeQueen(page);
  await solveFreeQueen(page);

  const done = page.getByTestId('training-complete');
  await expect(done.getByTestId('plan-run-go')).toBeVisible();
  await page.waitForTimeout(4_000);
  await expect(done).toBeVisible();
  // A supporter's plan cap isn't a limit: no upsell.
  await expect(done.getByTestId('training-capped')).toHaveCount(0);
  await done.getByRole('button', { name: 'Back to the dashboard' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
