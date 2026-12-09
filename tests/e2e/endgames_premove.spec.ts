import { devices, expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// Endgame play-outs on a phone: tap-tap moves, a premove queued while the
// engine judges / replies, evals on chess's universal scale (+ for White).

test.use({ ...devices['Pixel 7'] });

const PAST = new Date(Date.now() - 86_400_000).toISOString();
// A level king-and-pawn ending: pawns on, so no textbook draw ends it at once.
const KP_LEVEL = '4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 40';

const GAME = {
  id: 'g1', platform: 'lichess', username: 'tester', opponent: 'rival', pgn: '', time_control: '600+0', rated: true,
  result: '0-1', played_at: PAST, created_at: PAST, analyzed_at: PAST, eco: null, opening_name: null, user_color: 'white',
  user_rating: 1500, opponent_rating: 1500, clock_per_ply: null, total_plies: 120, parsed_metadata_at: null,
};
const SCENARIO = {
  id: 's2', user_id: 'e2e-user', game_id: 'g1', blunder_id: 'b1', start_fen: KP_LEVEL, user_color: 'white',
  deserved_result: 'draw', actual_result: 'loss', status: 'pending', attempts: 0, last_played_at: null, created_at: PAST,
};

async function tapSquare(page: Page, file: number, rank: number) {
  const box = (await page.locator('.cg-wrap cg-board').last().boundingBox())!;
  const sq = box.width / 8;
  await page.touchscreen.tap(box.x + sq * file + sq / 2, box.y + sq * (8 - rank) + sq / 2);
}

test('a premove queued while the engine replies is shown and the eval reads from White', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await stubApp(page, {
    profile: { lichess_username: 'tester', autoplay_refutation: false, show_answer_on_miss: false },
    endgameScenarios: [SCENARIO],
    games: [GAME],
  });
  await page.goto('/endgames');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('Hold this draw.')).toBeVisible();
  await expect(page.getByTestId('playout-fail-rule')).toBeVisible();
  await expect(page.getByText(/Loading position|Setting up the position/)).toHaveCount(0, { timeout: 60_000 });
  const board = page.locator('.cg-wrap cg-board').last();
  await board.scrollIntoViewIfNeeded();

  // Ke1-d2 by tap-tap.
  await tapSquare(page, 4, 1);
  await tapSquare(page, 3, 2);
  // Straight away, while the engine judges / replies: Kd2-d3 as a premove.
  await tapSquare(page, 3, 2);
  await tapSquare(page, 3, 3);
  await expect(page.locator('cg-board square.current-premove').first()).toBeVisible({ timeout: 5_000 });

  // After the reply the premove is played: the king stands on d3 with Black to move.
  await expect(page.locator('cg-board square.current-premove')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole('link', { name: /Analyze/ })).toHaveAttribute('href', /\/3K4\/4P3\/8_b_/, { timeout: 30_000 });
  // The eval reads on the universal scale (a signed number or 0.0).
  await expect(page.getByText(/(Eval [+-]?\d|^[+-]?\d+\.\d · level)/).first()).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
