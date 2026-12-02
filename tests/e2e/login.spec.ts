import { expect, test } from '@playwright/test';
import { stubRpc, stubSession } from './helpers/api';

// Signed out, with no API server: get-session answers null and RPCs get the
// empty defaults.
test.beforeEach(async ({ page }) => {
  await stubSession(page, null);
  await stubRpc(page);
});

test('login route renders and offers Google sign-in', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('img', { name: 'PatternChess' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Continue with Google/i })).toBeVisible();
});

test('protected route redirects to /login when signed out', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
});

test('login tells Chess.com players to continue with Google, naming the demo username', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByTestId('login-chesscom-note')).toContainText("You'll add your Chess.com username next.");

  await page.evaluate(() => localStorage.setItem('pc:demo-user', JSON.stringify({ platform: 'chesscom', username: 'knightowl' })));
  await page.reload();
  await expect(page.getByTestId('login-chesscom-note')).toContainText("we'll bring in knightowl's games");
});
