import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// /play is one campaign since 2027-01-01: The Lord of the Board, with a cover
// ("Enter campaign" / "Continue campaign") and the chapters' duels in order.
// Checkham City left the menus; its old links land on /play. The shared game
// loop (useBotGame: premoves, the result popup) is exercised on Radomir.

async function stub(page: Page, beaten: string[] = []) {
  return stubApp(page, {
    profile: { lichess_username: 'tester', daily_games_goal: 1 },
    rpc: {
      'supporters.mine': () => null,
      'bots.progress': () => ({
        progress: beaten.map((id) => ({ bot_id: id, wins: 1, losses: 0, draws: 0, beaten_at: new Date().toISOString() })),
        beaten,
        story: { rating: { rating: 1200, platform: 'lichess', category: 'blitz', siteRating: 1200 }, selfRating: null, dealAcceptedAt: null, solved: 0 },
      }),
      'bots.recordGame': () => ({ gameId: 'g-bot-1', firstWin: false, unlocked: null }),
      'games.get': () => null,
    },
  });
}

test('/play is the campaign: enter it, and the duels are listed in order', async ({ page }) => {
  await stub(page);
  await page.goto('/play');
  await expect(page.getByTestId('campaign-enter')).toHaveText('Enter campaign');
  await expect(page.getByTestId('campaign-progress')).toHaveAttribute('aria-label', '0 of 10 beaten');
  await expect(page.getByTestId('campaign-next')).toContainText('Radomir');
  await expect(page.getByTestId('campaign-duel-radomir')).toHaveText('Next');
  await expect(page.getByTestId('campaign-chapter-rebel')).toContainText('Baron chapter');
  await expect(page.getByText('Checkham City')).toHaveCount(0);
  await page.getByTestId('campaign-door').click();
  await expect(page).toHaveURL(/\/play\/lord-of-the-board$/);
});

test('a campaign under way says Continue, and the next duel is marked', async ({ page }) => {
  await stub(page, ['radomir', 'loche']);
  await page.goto('/play');
  await expect(page.getByTestId('campaign-enter')).toHaveText('Continue campaign');
  await expect(page.getByTestId('campaign-progress')).toHaveAttribute('aria-label', '2 of 10 beaten');
  await expect(page.getByTestId('campaign-duel-radomir')).toContainText('Beaten');
  await expect(page.getByTestId('campaign-duel-ida-valaris')).toHaveText('Next');
});

test('Checkham City links land on the campaign', async ({ page }) => {
  await stub(page);
  await page.goto('/play/checkham-city');
  await expect(page).toHaveURL(/\/play$/);
  await page.goto('/play/pawnguin');
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByTestId('campaign-door')).toBeVisible();
});

async function dragger(page: Page) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const drag = async (fromFile: number, fromRow: number, toFile: number, toRow: number) => {
    await page.mouse.move(box.x + sq * (fromFile + 0.5), box.y + sq * (fromRow + 0.5));
    await page.mouse.down();
    await page.mouse.move(box.x + sq * (toFile + 0.5), box.y + sq * (toRow + 0.5), { steps: 6 });
    await page.mouse.up();
  };
  return { box, sq, drag };
}

test('a premove made while the challenger thinks plays when the reply lands', async ({ page }) => {
  await stub(page);
  await page.goto('/play/radomir');
  await page.getByTestId('story-start').click();
  const { drag } = await dragger(page);
  await drag(4, 6, 4, 4); // e2-e4
  await expect(page.getByTestId('story-status')).toHaveAttribute('data-turn', 'bot');
  await drag(3, 6, 3, 4); // d2-d4, queued while Radomir thinks
  await expect(page.locator('square.current-premove')).toHaveCount(2);
  // The class alone isn't enough: the squares must actually be painted.
  const painted = await page.locator('square.current-premove').evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return s.backgroundImage !== 'none' || s.backgroundColor !== 'rgba(0, 0, 0, 0)';
    }),
  );
  expect(painted).toEqual([true, true]);
  await expect(page.getByTestId('story-moves')).toContainText(/2\. d4/, { timeout: 30_000 });
  await expect(page.locator('square.current-premove')).toHaveCount(0);
});

for (const how of ['right-click', 'click an empty square'] as const) test(`a premove cancelled by ${how} never plays`, async ({ page }) => {
  await stub(page);
  await page.goto('/play/radomir');
  await page.getByTestId('story-start').click();
  const { box, sq, drag } = await dragger(page);
  await drag(4, 6, 4, 4); // e2-e4
  await drag(3, 6, 3, 4); // d2-d4 premove
  await expect(page.locator('square.current-premove')).toHaveCount(2);
  // On the board itself, as on Lichess: right-click, or a click on an empty square.
  await page.mouse.click(box.x + sq * 0.5, box.y + sq * 3.5, how === 'right-click' ? { button: 'right' } : {});
  await expect(page.locator('square.current-premove')).toHaveCount(0);
  await expect(page.getByTestId('story-moves')).toContainText(/1\. e4 \S+/, { timeout: 30_000 });
  await expect(page.locator('square.premove-dest, square.current-premove')).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(page.getByTestId('story-moves')).not.toContainText('2.');
});

test('the result popup closes to the final board and comes back', async ({ page }) => {
  await stub(page);
  await page.goto('/play/radomir');
  await page.getByTestId('story-start').click();
  await page.getByTestId('story-resign').click();
  await expect(page.getByTestId('story-result-popup')).toBeVisible();
  await page.getByTestId('story-see-board').click();
  await expect(page.getByTestId('story-result-popup')).toHaveCount(0);
  await page.getByTestId('story-show-result').click();
  await expect(page.getByTestId('story-result-popup')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('story-result-popup')).toHaveCount(0);
});
