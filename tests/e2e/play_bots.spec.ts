import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// The bot ladder (/play): free players have the first two villains open and
// the rest locked behind the one before; a game runs against the real Maia
// net in the browser and is recorded through bots.recordGame.

async function stub(page: Page, beaten: string[] = []) {
  return stubApp(page, {
    profile: { lichess_username: 'tester', daily_games_goal: 1 },
    rpc: {
      'supporters.mine': () => null,
      'bots.progress': () => ({
        progress: beaten.map((id) => ({ bot_id: id, wins: 1, losses: 0, draws: 0, beaten_at: new Date().toISOString() })),
        beaten,
      }),
      'bots.recordGame': () => ({ gameId: 'g-bot-1', firstWin: false, unlocked: null }),
      'games.get': () => null,
    },
  });
}

test('free players have the first two villains open; a locked one opens the supporter sheet', async ({ page }) => {
  await stub(page);
  await page.goto('/play');
  await expect(page.getByTestId('play-progress')).toHaveText('0 of 8 villains beaten');
  await expect(page.getByTestId('bot-pawnguin')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('bot-poisoned-pawn')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('bot-en-purrsant')).toHaveAttribute('data-state', 'locked');
  await expect(page.getByTestId('bot-en-purrsant')).toContainText('Beat Poisoned Pawn to unlock');
  await page.getByTestId('bot-clown-with-the-crown').click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('beating a villain opens the next one', async ({ page }) => {
  await stub(page, ['pawnguin', 'poisoned-pawn']);
  await page.goto('/play');
  await expect(page.getByTestId('bot-pawnguin')).toHaveAttribute('data-state', 'beaten');
  await expect(page.getByTestId('bot-en-purrsant')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('bot-rookler')).toHaveAttribute('data-state', 'locked');
});

test('a game against Pawnguin: Maia replies, resigning records the loss', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/play/pawnguin');
  await expect(page.getByTestId('bot-intro-text')).toContainText('Pawnguin');
  await page.getByTestId('bot-start').click();
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  await page.mouse.move(box.x + sq * 4.5, box.y + sq * 6.5); // e2
  await page.mouse.down();
  await page.mouse.move(box.x + sq * 4.5, box.y + sq * 4.5, { steps: 6 }); // e4
  await page.mouse.up();
  // The net loads and answers: two half-moves in the list.
  await expect(page.getByTestId('bot-moves')).toContainText(/1\. e4 \S+/, { timeout: 30_000 });
  await page.getByTestId('bot-resign').click();
  await expect(page.getByTestId('bot-result')).toHaveAttribute('data-result', 'loss');
  const call = await rec.waitFor('bots.recordGame', () => true);
  expect(call.args).toMatchObject({ botId: 'pawnguin', userColor: 'white', result: 'loss' });
  expect(String(call.args.moves)).toContain('1. e4');
  await expect(page.getByTestId('bot-review')).toHaveAttribute('href', '/review/g-bot-1');
});
