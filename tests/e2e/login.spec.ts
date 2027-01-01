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

test('"Sign up" links open the page titled for a new account, email in sign-up mode', async ({ page }) => {
  await page.goto('/login?mode=signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Continue with Google/i })).toBeVisible();
  await expect(page.getByTestId('email-auth-form')).toHaveAttribute('data-mode', 'signup');
  // Plain /login stays the sign-in page.
  await page.goto('/login');
  await expect(page.getByTestId('login-signup-title')).toHaveCount(0);
  await expect(page.getByTestId('email-auth-form')).toHaveAttribute('data-mode', 'signin');
});
