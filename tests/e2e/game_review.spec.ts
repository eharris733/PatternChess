import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// The question-led review (/review/:gameId): the engine (real Stockfish in the
// browser) scores the game, five questions come first, each verdict pops up
// over an analysis board, then the summary; answers are saved through
// reviews.save and positions through blunders.insert.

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

async function dragMove(page: Page, from: { file: number; rank: number }, to: { file: number; rank: number }) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const px = (s: { file: number; rank: number }) => ({ x: box.x + sq * s.file + sq / 2, y: box.y + sq * (8 - s.rank) + sq / 2 });
  await page.mouse.move(px(from).x, px(from).y);
  await page.mouse.down();
  await page.mouse.move(px(to).x, px(to).y, { steps: 8 });
  await page.mouse.up();
}

async function stub(page: Page, game: typeof GAME) {
  await page.route('**/api/book', (route) => route.fulfill({ status: 503, body: '' }));
  return stubApp(page, {
    games: [game],
    rpc: {
      'games.get': () => game,
      'reviews.get': () => null,
      'reviews.save': () => ({ ok: true }),
      'blunders.forGames': () => [],
      'blunders.insert': () => null,
    },
  });
}

test('five questions with popup verdicts, lines on the board, saving to training, then the full review', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const rec = await stub(page, GAME);
  await page.goto('/review/g-review');
  await expect(page.getByTestId('review-preparing')).toBeVisible();
  await expect(page.getByTestId('review-prompt')).toHaveText('Brilliant or blunder?', { timeout: 120_000 });
  await expect(page.getByTestId('answer-great')).toBeVisible();

  let asked = 0;
  let explored = false;
  let saved = false;
  let judged = false;
  for (let i = 0; i < 5; i++) {
    const mine = (await page.getByText(/^You played/).count()) > 0;
    // Call your own move a mistake once: that (and only that) asks for an alternative.
    const answer = mine && !judged ? 'mistake' : 'good';
    await page.getByTestId(`answer-${answer}`).click();
    if (answer === 'mistake') {
      await expect(page.getByTestId('review-better')).toBeVisible();
      await dragMove(page, { file: 0, rank: 2 }, { file: 0, rank: 3 }); // a3, legal in every position here
      await expect(page.getByTestId('review-better-result')).toBeVisible({ timeout: 30_000 });
      judged = true;
    } else {
      await expect(page.getByTestId('review-better')).toHaveCount(0);
    }
    await expect(page.getByTestId('review-verdict')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('review-reveal')).toBeInViewport();
    if (!saved && (await page.getByTestId('review-save').isVisible())) {
      await page.getByTestId('review-save').click();
      await expect(page.getByTestId('review-saved')).toBeVisible();
      saved = true;
      const call = await rec.waitFor('blunders.insert', () => true);
      expect(call.args.revive).toBe(true);
      const row = (call.args.blunders as Record<string, unknown>[])[0];
      expect(row).toMatchObject({ game_id: 'g-review', kind: 'tactic', side_to_move: 'white' });
      expect(row.solution_line).toMatchObject({ v: 1 });
      expect(Array.isArray(row.motifs)).toBe(true);
    }
    if (!explored) {
      // Branch a line from the start: 1. d4 instead of 1. e4.
      await page.getByRole('button', { name: 'First move' }).click();
      await dragMove(page, { file: 3, rank: 2 }, { file: 3, rank: 4 });
      const side = page.locator('[data-testid="review-moves"] [data-main="0"]');
      await expect(side.first()).toHaveText('1. d4');
      await page.getByTestId('engine-toggle').click();
      await expect(page.getByTestId('engine-eval')).toHaveText(/^[+-]?\d+\.\d|#/, { timeout: 20_000 });
      await page.waitForTimeout(400); // board + popup animations
      await page.screenshot({ path: testInfo.outputPath('review-reveal-desktop.png') });
      await page.getByTestId('engine-toggle').click();
      explored = true;
    }
    asked++;
    await page.getByTestId('review-next').click();
    if (await page.getByTestId('review-summary').isVisible()) break;
  }
  expect(asked).toBe(5);
  expect(judged).toBe(true);
  expect(saved).toBe(true);
  await expect(page.getByTestId('review-score')).toContainText(/You read \d of 5 moves right/);
  await expect(page.getByTestId('review-graph')).toBeVisible();
  await expect(page.locator('[data-testid="review-moves"] [data-main="1"]')).toHaveCount(14);
  // The line played during the questions is still there.
  await expect(page.locator('[data-testid="review-moves"] [data-main="0"]').first()).toHaveText('1. d4');
  await page.locator('[data-testid="review-moves"] [data-main="1"]').nth(6).click(); // 4. Nxe5
  await expect(page.getByTestId('review-move-card')).toContainText('4. Nxe5');
  await page.waitForTimeout(400); // board + popup animations
      await page.screenshot({ path: testInfo.outputPath('review-summary-desktop.png'), fullPage: true });
  const save = await rec.waitFor('reviews.save', () => true);
  expect(save.args).toMatchObject({ gameId: 'g-review', maxScore: 10 });
  expect(save.args.answers as unknown[]).toHaveLength(5);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a bot game asks only about your moves, and the verdict pops up without scrolling', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await stub(page, { ...GAME, id: 'g-bot', external_game_id: 'bot:1234', opponent: 'Rookie Rob' });
    await page.goto('/review/g-bot');
    await expect(page.getByTestId('review-prompt')).toBeVisible({ timeout: 120_000 });
    await page.waitForTimeout(400); // board + popup animations
      await page.screenshot({ path: testInfo.outputPath('review-question-phone.png') });
    for (let i = 0; i < 5; i++) {
      await expect(page.getByText(/^You played/)).toBeVisible();
      await expect(page.getByText(/^Your opponent played/)).toHaveCount(0);
      await page.getByTestId('answer-good').click();
      await expect(page.getByTestId('review-verdict')).toBeInViewport({ timeout: 30_000 });
      await expect(page.getByTestId('review-next')).toBeInViewport();
      if (i === 0) {
        await page.waitForTimeout(400); // board + popup animations
        await page.screenshot({ path: testInfo.outputPath('review-reveal-phone.png') });
      }
      await page.getByTestId('review-next').click();
      if (await page.getByTestId('review-summary').isVisible()) break;
    }
    await expect(page.getByTestId('review-summary')).toBeVisible();
  });
});

// Scholar's mate: the review of a game that ends in checkmate opens on the mating move.
const MATE_PGN = '[White "tester"]\n[Black "rival"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const MATE_GAME = { ...GAME, id: 'g-mate', pgn: MATE_PGN, result: '1-0', external_game_id: 'matemate' };
const SAVED_REVIEW = { game_id: 'g-mate', answers: [], score: 0, max_score: 0, completed_at: PAST };

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test.describe(`checkmate on ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('the mating move reads Checkmate, and the eval bar is full for the winner', async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      await page.route('**/api/book', (route) => route.fulfill({ status: 503, body: '' }));
      await stubApp(page, {
        games: [MATE_GAME],
        rpc: {
          'games.get': () => MATE_GAME,
          'reviews.get': () => SAVED_REVIEW,
          'blunders.forGames': () => [],
        },
      });
      await page.goto('/review/g-mate');
      await expect(page.getByTestId('review-summary')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('review-move-card')).toContainText('4. Qxf7#');
      await expect(page.getByTestId('review-move-eval')).toHaveText('Eval #1 → Checkmate');
      await page.getByTestId('engine-toggle').click();
      const label = page.getByTestId('engine-eval');
      await expect(label).toHaveText('Checkmate');
      // The label never runs into the bar, and White's share fills it.
      const bar = page.getByTestId('engine-bar');
      const [l, b] = [(await label.boundingBox())!, (await bar.boundingBox())!];
      expect(l.x + l.width).toBeLessThanOrEqual(b.x);
      await expect(page.getByTestId('engine-bar-white')).toHaveAttribute('style', /width: 100%/);
      await page.waitForTimeout(400); // board animations
      await page.screenshot({ path: testInfo.outputPath(`review-checkmate-${viewport.name}.png`), fullPage: true });
    });
  });
}

// Audit 3.11: a Brilliant / Great link carries ?ply=, so the review opens at that move, past the quiz.
test('?ply= opens the full review at that move, even before the quiz was answered', async ({ page }) => {
  test.setTimeout(90_000);
  await stub(page, GAME);
  // Ply 6 is White's 4. Nxe5 (plies count from 0).
  await page.goto('/review/g-review?ply=6');
  await expect(page.getByTestId('review-summary')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('review-question')).toHaveCount(0);
  await expect(page.getByTestId('review-move-card')).toContainText('4. Nxe5');
});
