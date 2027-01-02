import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// Opening drills: the user's game plays out up to the position, then the
// prompt asks for the move; a miss reads "Not book" and slides back (three
// tries, then the answer), a book move reads "Book move" with who plays it
// and the player's own games from the position.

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


// After 1.e4 e5 the user (White) played 2.Qh5 in the game; theory is Nf3 / Bc4.
const FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const EPD = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -';

const OPENING_DRILL = {
  id: 'o1',
  game_id: 'g1',
  kind: 'opening',
  fen: FEN,
  move_number: 2,
  played_move: 'd1h5',
  correct_moves: [
    { move: 'g1f3', eval: 30 },
    { move: 'f1c4', eval: 25 },
  ],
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
    theoryMoves: [
      { uci: 'g1f3', san: 'Nf3', games: 900, share: 80, moverWinPct: 38, tier: 'otb' },
      { uci: 'f1c4', san: 'Bc4', games: 100, share: 9, moverWinPct: 35, tier: 'otb' },
    ],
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
  return stubApp(page, {
    profile: PROFILE,
    blunders: [OPENING_DRILL],
    games: [GAME],
    rpc: {
      // A real session row, so the session's progress writes (sessions.update) happen.
      'sessions.create': (args) => ({
        id: 's1',
        user_id: 'e2e-user',
        started_at: new Date().toISOString(),
        ended_at: null,
        local_date: args.localDate,
        blunders_attempted: 0,
        blunders_correct: 0,
        cycles_completed: 0,
      }),
    },
  });
}

/** Opening drills live in an openings session, as /openings starts it. */
async function openOpenings(page: Page) {
  await page.goto('/openings');
  await page.evaluate(() => {
    window.history.pushState({ usr: { kindFilter: 'opening', returnTo: '/openings' }, key: 'e2e', idx: 1 }, '', '/training');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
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

test('an opening drill plays the game out, then a book move reads Book move with the chart and your games', async ({ page }) => {
  const rpc = await stub(page);
  await openOpenings(page);

  // Intro: the opening is named and the game replays before the prompt.
  await expect(page.getByTestId('opening-drill-name')).toHaveText("King's Pawn Game: Wayward Queen Attack");
  await expect(page.getByTestId('skip-intro')).toBeVisible();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play', { timeout: 10_000 });
  await expect(page.getByTestId('drill-your-game')).toHaveText(
    'Find the book move.',
  );
  // No move lists: the intro already played the opening out on the board.
  await expect(page.getByTestId('opening-line')).toHaveCount(0);

  // 2.Nf3 — a theory move.
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 });
  const verdict = page.getByTestId('opening-verdict');
  await expect(verdict.getByTestId('drill-verdict')).toHaveText('Nf3 · Book move');
  // Who plays it: the chart, captioned with the tier's rating floor.
  const chart = verdict.getByTestId('theory-moves-line');
  await expect(chart).toContainText('Players rated 2200+ (OTB) play');
  await expect(chart).toContainText('80%');
  // Solved: now the move from the game shows.
  await expect(verdict.getByTestId('opening-game-move')).toContainText('2.Qh5');
  // No repertoire, no move lists, no "Best: X (your move)" line.
  await expect(page.getByTestId('add-to-repertoire')).toHaveCount(0);
  await expect(page.getByTestId('opening-game-line')).toHaveCount(0);
  await expect(verdict).not.toContainText('your move');
  // The player's games from this position, each opening its review.
  const games = verdict.getByTestId('opening-position-game');
  await expect(games).toHaveCount(1);
  await expect(games.first()).toContainText('vs rival');
  await expect(games.first()).toContainText('Rapid');
  await expect(games.first()).toHaveAttribute('href', '/review/g1');
  expect(rpc.callsTo('repertoire.upsert')).toHaveLength(0);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('training-complete')).toBeVisible();
});

test('three misses on an opening drill reveal the book move with the same panel', async ({ page }) => {
  await stub(page);
  await openOpenings(page);
  await page.getByTestId('skip-intro').click();
  for (let miss = 1; miss <= 3; miss++) {
    await expect(page.getByTestId('drill-prompt')).toHaveText('White to play', { timeout: 10_000 });
    // 2.Ba6: legal, not book.
    await dragMove(page, { file: 5, rank: 1 }, { file: 0, rank: 6 });
    await expect(page.getByTestId('drill-miss')).toHaveText('2.Ba6 · Not book', { timeout: 20_000 });
    if (miss < 3) {
      await expect(page.getByTestId('opening-verdict')).toHaveCount(0);
      await expect(page.getByText('Nf3')).toHaveCount(0);
      // A miss waits for Try again (walkthrough F4); the third goes on to the answer.
      await page.keyboard.press('Space');
    }
    await expect(page.getByTestId('drill-miss')).toHaveCount(0, { timeout: 5_000 });
  }
  const revealed = page.getByTestId('drill-revealed');
  // Play the answer (Nf3) first; then the panel shows the book and your games.
  await expect(revealed.getByTestId('drill-play-answer')).toBeVisible();
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 });
  await expect(revealed.getByTestId('drill-verdict')).toHaveText('Nf3 · Book move');
  await expect(revealed.getByTestId('theory-moves-line')).toContainText('80%');
  await expect(revealed.getByTestId('opening-position-game')).toHaveCount(1);
  await page.getByTestId('drill-next').click();
  // Back for another try before the session ends.
  await expect(page.getByTestId('drill-title')).toHaveText('Missed ones');
  await expect(page.getByTestId('drill-counter')).toHaveText('1 left');
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play', { timeout: 10_000 });
  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 });
  await page.getByTestId('drill-next').click();
  await expect(page.getByTestId('training-complete')).toBeVisible();
});

test('a miss reads Not book, then Try again slides the board back', async ({ page }) => {
  await stub(page);
  await openOpenings(page);
  await page.getByTestId('skip-intro').click();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play');

  // 2.Ba6: legal, not book (and it hangs the bishop).
  await dragMove(page, { file: 5, rank: 1 }, { file: 0, rank: 6 });
  await expect(page.getByTestId('drill-miss')).toHaveText('2.Ba6 · Not book', { timeout: 20_000 });
  await page.getByTestId('drill-slide-back').click();
  await expect(page.getByTestId('drill-miss')).toHaveCount(0, { timeout: 5_000 });
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play');
});

test('Space skips the intro, and an opening drill never fills the daily "Train" goal', async ({ page }) => {
  const rpc = await stub(page);
  await openOpenings(page);
  await expect(page.getByTestId('skip-intro')).toBeVisible();
  await page.keyboard.press('Space');
  // Well under the ~2.5s the full replay takes.
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play', { timeout: 1500 });

  await dragMove(page, { file: 6, rank: 1 }, { file: 5, rank: 3 });
  await expect(page.getByTestId('opening-verdict')).toContainText('Nf3 · Book move');
  // training_sessions feeds "Train N positions"; openings have their own step.
  await expect.poll(() => rpc.callsTo('sessions.update').length).toBeGreaterThan(0);
  for (const w of rpc.callsTo('sessions.update')) expect(w.args.patch.blunders_attempted ?? 0).toBe(0);
});

test('a click on the board skips the intro (walkthrough F5)', async ({ page }) => {
  await stub(page);
  await openOpenings(page);
  await expect(page.getByTestId('skip-intro')).toBeVisible();
  await page.getByTestId('intro-board-skip').click();
  await expect(page.getByTestId('drill-prompt')).toHaveText('White to play', { timeout: 1500 });
});
