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

test('the email form says what is wrong instead of silently refusing', async ({ page }) => {
  let signUps = 0;
  await page.route('**/api/auth/sign-up/email', (route) => {
    signUps++;
    return route.abort('connectionfailed');
  });
  await page.goto('/login?mode=signup');
  await expect(page.getByText('8 characters or more.')).toBeVisible();
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-password').fill('short');
  await page.getByTestId('email-auth-submit').click();
  await expect(page.getByTestId('email-auth-error')).toHaveText('Use a password of 8 characters or more.');
  expect(signUps).toBe(0);
  // A failed request never leaves the button dead.
  await page.getByTestId('email-auth-password').fill('correct-horse-1');
  await page.getByTestId('email-auth-submit').click();
  await expect(page.getByTestId('email-auth-error')).toHaveText("That didn't work. Please try again.");
  await expect(page.getByTestId('email-auth-submit')).toBeEnabled();
});
