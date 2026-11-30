import { expect, test } from '@playwright/test';
import { stubApp } from './helpers/api';

// The question-led review (/review/:gameId): the engine (real Stockfish in the
// browser) scores the game, five questions come first, then the summary,
// and the answers are saved through reviews.save.

const PAST = new Date(Date.now() - 3_600_000).toISOString();
// The Blackburne Shilling trap: White grabs on e5 and f7 and gets mated.
const PGN = '[White "tester"]\n[Black "rival"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1';

const GAME = {
  id: 'g-review',
  user_id: 'e2e-user',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: PGN,
  time_control: '600',
  rated: false,
  result: '0-1',
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  user_color: 'white',
  external_game_id: 'abcdefgh',
};

test('five questions, then the full review, and the answers are saved', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/book', (route) => route.fulfill({ status: 503, body: '' }));
  const rec = await stubApp(page, {
    games: [GAME],
    rpc: {
      'games.get': () => GAME,
      'reviews.get': () => null,
      'reviews.save': () => ({ ok: true }),
      'blunders.forGames': () => [],
    },
  });
  await page.goto('/review/g-review');
  await expect(page.getByTestId('review-preparing')).toBeVisible();
  await expect(page.getByTestId('review-prompt')).toHaveText('Brilliant or blunder?', { timeout: 90_000 });

  let asked = 0;
  for (let i = 0; i < 5; i++) {
    await page.getByTestId('answer-good').click();
    if (await page.getByTestId('review-better').isVisible()) await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByTestId('review-verdict')).toBeVisible({ timeout: 30_000 });
    asked++;
    await page.getByTestId('review-next').click();
    if (await page.getByTestId('review-summary').isVisible()) break;
  }
  expect(asked).toBe(5);
  await expect(page.getByTestId('review-score')).toContainText(/You read \d of 5 moves right/);
  await expect(page.getByTestId('review-graph')).toBeVisible();
  await expect(page.getByTestId('review-moves').locator('button')).toHaveCount(14);
  const save = await rec.waitFor('reviews.save', () => true);
  expect(save.args).toMatchObject({ gameId: 'g-review', maxScore: 10 });
  expect(save.args.answers as unknown[]).toHaveLength(5);
});
