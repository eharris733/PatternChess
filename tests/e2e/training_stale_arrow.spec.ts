import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// Regression (2026-12-03, guest onboarding): the green "correct" arrow of one
// position (Black's ...Bxa6, e2→a6) stayed on the board for the next one
// (White to move, where e2 is empty). Positions from a real report.

const PAST = new Date(Date.now() - 86_400_000).toISOString();

const PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  avatar_url: null,
  lichess_username: 'tester',
  chesscom_username: null,
  preferred_rated_only: true,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  created_at: PAST,
  current_streak_days: 0,
  longest_streak_days: 0,
  last_drill_local_date: null,
  timezone: null,
  board_theme: 'default',
  show_engine_evals: false,
  reveal_before_solve: false,
};

function row(id: string, o: Record<string, unknown>) {
  return {
    id,
    game_id: 'g1',
    move_number: 30,
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    kind: 'tactic',
    ...o,
  };
}

const BXA6 = row('b-bxa6', {
  fen: '2r3k1/3n1pp1/N2p3p/P2Pp3/4N2b/4BP1P/4b1P1/1R4K1 b - - 0 35',
  side_to_move: 'black',
  played_move: 'c8c2',
  correct_moves: [{ move: 'e2a6', eval: 321 }],
  solution_line: {
    pv: ['e2a6', 'e4d6', 'c8a8', 'g2g4', 'd7f6', 'd6f5', 'f6d5', 'f5h4', 'd5e3', 'h4f5'],
    playedPv: ['a6b4', 'c2c8', 'a5a6', 'c8a8', 'a6a7', 'g8f8', 'e4d6', 'h4e7', 'd6f5', 'e7b4'],
    v: 1,
  },
  eval_before: 321,
  eval_after: -297,
  eval_swing: 60,
  motifs: ['hangingPiece'],
  phase: 'endgame',
});

const MATE = row('b-mate', {
  fen: '8/p2B2bp/1p4p1/k5q1/2P2p2/8/PP3PPP/1R4K1 w - - 0 29',
  side_to_move: 'white',
  played_move: 'd7c8',
  correct_moves: [{ move: 'b2b4', eval: 9998 }],
  solution_line: { pv: ['b2b4', 'a5a6', 'd7c8'], playedPv: [], v: 1 },
  eval_before: 9998,
  eval_after: 466,
  eval_swing: 55,
  motifs: ['missedMate'],
  phase: 'middlegame',
});

const GUEST_PGN = '[Event "Rated blitz game"]\n[White "magnus"]\n[Black "x"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0\n';

const GAME = {
  id: 'g1',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: '',
  time_control: '600',
  rated: true,
  result: null,
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  user_color: 'black',
  clock_per_ply: [],
  total_plies: 2,
};

async function play(page: Page, uci: string, orientation: 'white' | 'black') {
  const board = page.locator('cg-board');
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const at = (s: string) => {
    const file = s.charCodeAt(0) - 97;
    const rank = Number(s[1]);
    const col = orientation === 'white' ? file : 7 - file;
    const r = orientation === 'white' ? 8 - rank : rank - 1;
    return { x: box.x + sq * col + sq / 2, y: box.y + sq * r + sq / 2 };
  };
  const from = at(uci.slice(0, 2));
  const to = at(uci.slice(2, 4));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

/** Arrows (and circles) drawn on the board right now. */
async function arrowCount(page: Page): Promise<number> {
  return page.locator('cg-container svg.cg-shapes line').count();
}

for (const reveal of [false, true]) for (const waitMs of [100, 2500]) test(`a solved position's arrow never stays on the next one (reveal ${reveal}, next after ${waitMs} ms)`, async ({ page }) => {
  await stubApp(page, { profile: { ...PROFILE, reveal_before_solve: reveal }, blunders: [BXA6, MATE], games: [GAME] });
  await page.goto('/training');

  if (reveal) await page.getByRole('button', { name: /I'm ready/i }).click();
  await expect(page.getByText('Black to play')).toBeVisible();
  await play(page, 'e2a6', 'black');
  await expect.poll(() => arrowCount(page)).toBeGreaterThan(0);
  await page.waitForTimeout(waitMs);

  await page.getByTestId('drill-next').click();
  if (reveal) await page.getByRole('button', { name: /I'm ready/i }).click();
  await expect(page.getByText('White to play')).toBeVisible();
  await page.waitForTimeout(3000);
  const lines = await page.locator('cg-container svg.cg-shapes line').evaluateAll((ls) => ls.map((l) => l.outerHTML.slice(0, 120)));
  expect(lines).toEqual([]);
});

// Three misses (with every help pref on: the guest defaults for lower
// ratings) reveal the answer arrow (review round 2); moving on with Next must
// not leave it on the next position.
for (const waitMs of [300, 1500, 4000])
  test(`a revealed answer's arrow never stays on the next position (next after ${waitMs} ms)`, async ({ page }) => {
    await stubApp(page, {
      profile: { ...PROFILE, reveal_before_solve: true, autoplay_refutation: true, show_answer_on_miss: true },
      blunders: [BXA6, MATE],
      games: [GAME],
    });
    await page.goto('/training');
    await page.getByRole('button', { name: /I'm ready/i }).click();
    for (let miss = 1; miss <= 3; miss++) {
      await expect(page.getByText('Black to play')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('drill-tries')).toHaveAttribute('data-used', String(miss - 1));
      await play(page, 'c8c2', 'black'); // the game move again: a miss
      await expect(page.getByTestId('drill-miss')).toBeVisible({ timeout: 60_000 });
      // A miss waits for Try again (walkthrough F4); the third goes on to the answer.
      if (miss < 3) await page.getByTestId('drill-slide-back').click();
      await expect(page.getByTestId('drill-miss')).toHaveCount(0, { timeout: 10_000 });
    }
    await expect(page.getByTestId('drill-revealed')).toBeVisible({ timeout: 10_000 });
    await play(page, 'e2a6', 'black'); // the revealed answer, played out
    await page.waitForTimeout(waitMs);
    await page.getByTestId('drill-next').click();
    await page.getByRole('button', { name: /I'm ready/i }).click();
    await expect(page.getByText('White to play')).toBeVisible();
    await page.waitForTimeout(4000);
    const lines = await page.locator('cg-container svg.cg-shapes line').evaluateAll((ls) => ls.length);
    expect(lines).toBe(0);
  });

// The real report: a guest (auto-started session, showcase order) with the
// lower-rating feedback defaults (reveal, autoplay, show answer all on).
test('guest: the Bxa6 arrow is gone on the next position', async ({ page }) => {
  await page.route('https://lichess.org/api/games/user/**', (route) => {
    const max = new URL(route.request().url()).searchParams.get('max');
    return route.fulfill({ status: 200, contentType: 'application/x-chess-pgn', body: max === '1' ? GUEST_PGN : '' });
  });
  await stubApp(page, {
    user: null,
    profile: {
      id: 'e2e-guest',
      display_name: null,
      lichess_username: null,
      chesscom_username: null,
      created_at: new Date().toISOString(),
      autoplay_refutation: true,
      show_answer_on_miss: true,
      reveal_before_solve: true,
      leaderboard_opt_out: true,
    },
    games: [GAME],
    blunders: [{ ...BXA6, eval_swing: 90 }, MATE],
  });
  await page.goto('/');
  await page.locator('#demo-username').fill('magnus');
  await page.getByTestId('guest-start').click();
  // The onboarding questions (2026-12-16): no ratings stubbed, so pick a time
  // control; the target question is skipped without a rating.
  await page.getByTestId('onb-tc-blitz').click();
  await page.getByTestId('onb-tc-next').click();
  await page.getByTestId('onb-minutes-next').click();
  await page.getByTestId('onb-focus-next').click();
  await page.getByTestId('onb-plan-start').click();
  await expect(page.getByTestId('guest-app-shell')).toBeVisible({ timeout: 15_000 });
  const ready = page.getByRole('button', { name: /I'm ready/i });

  // Reveal mode opens on the review step; wait for it (or the prompt) first.
  await expect(ready.or(page.getByText('Black to play'))).toBeVisible({ timeout: 15_000 });
  if (await ready.isVisible()) await ready.click();
  await expect(page.getByText('Black to play')).toBeVisible({ timeout: 15_000 });
  // The first-drill tutorial covers the page until it's skipped.
  await page.getByTestId('drill-walkthrough-skip').click({ timeout: 15_000 });
  await play(page, 'e2a6', 'black');
  const go = page.getByTestId('drill-next');
  await expect(go).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await go.click();
  if (await ready.isVisible({ timeout: 5000 }).catch(() => false)) await ready.click();
  await expect(page.getByText('White to play')).toBeVisible();
  await page.waitForTimeout(3000);
  const lines = await page.locator('cg-container svg.cg-shapes line').count();
  expect(lines).toBe(0);
});
