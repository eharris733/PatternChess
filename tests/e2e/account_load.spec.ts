import { expect, test, type Page } from '@playwright/test';
import { E2E_USER, rpcError, seededHandlers, stubApp, stubRpc, stubSession } from './helpers/api';

/**
 * Signing back in (2026-12-19 feedback: a blank page after signing out and in).
 * One failed read is retried; when it keeps failing, the page says so with a
 * way out; a device that has signed in before is offered Sign in first.
 */
const USER = { ...E2E_USER, createdAt: '2026-10-01T00:00:00.000Z' };
const LICHESS = { id: 'li', email: 'drgoose@lichess.invalid', name: 'DrGoose', emailVerified: false, createdAt: '2026-10-01T00:00:00.000Z' };

async function failing(page: Page, user: typeof USER | typeof LICHESS, fails: () => boolean) {
  await stubSession(page, user);
  const h = seededHandlers({
    profile: { id: user.id, lichess_username: 'DrGoose', contact_email: 'a@example.com', contact_email_verified_at: '2026-10-02T00:00:00.000Z' },
  });
  return stubRpc(page, {
    ...h,
    'profile.getOrCreate': (a, c) => (fails() ? rpcError(500) : h['profile.getOrCreate'](a, c)),
  });
}

for (const [name, user] of [['Google', USER], ['Lichess', LICHESS]] as const) {
  test(`${name}: one failed account load recovers by itself`, async ({ page }) => {
    let n = 0;
    const rpc = await failing(page, user, () => n++ === 0);
    await page.goto('/dashboard');
    await expect(page.getByText('Still loading. Trying again…')).toBeVisible();
    await expect(page.getByTestId('daily-plan')).toBeVisible({ timeout: 10_000 });
    expect(rpc.callsTo('profile.getOrCreate').length).toBe(2);
  });
}

test('an account that keeps failing shows the error card; Try again loads it', async ({ page }) => {
  let down = true;
  await failing(page, USER, () => down);
  await page.goto('/dashboard');
  const card = page.getByTestId('account-load-error');
  await expect(card).toContainText("We couldn't load your account", { timeout: 15_000 });
  await expect(card).toContainText('Your training is safe. Check your connection and try again.');
  await expect(page.getByTestId('daily-plan')).toHaveCount(0);
  down = false;
  await card.getByTestId('account-retry').click();
  await expect(page.getByTestId('daily-plan')).toBeVisible({ timeout: 10_000 });
});

test('the error card can sign out', async ({ page }) => {
  await failing(page, LICHESS, () => true);
  await page.goto('/training');
  const card = page.getByTestId('account-load-error');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
});

test('a failed session read is retried, never read as signed out', async ({ page }) => {
  await stubApp(page, { user: USER });
  let n = 0;
  await page.route('**/api/auth/get-session*', (route) =>
    n++ === 0 ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"busy"}' }) : route.fallback(),
  );
  await page.goto('/dashboard');
  await expect(page.getByTestId('daily-plan')).toBeVisible({ timeout: 15_000 });
});

test('a session check that never answers: the app offers a retry, /login shows its form', async ({ page }) => {
  test.setTimeout(60_000);
  await stubRpc(page);
  await page.route('**/api/auth/get-session*', () => new Promise(() => {}));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: /google/i })).toBeVisible({ timeout: 10_000 });
  await page.goto('/dashboard');
  await expect(page.getByTestId('account-load-error')).toBeVisible({ timeout: 35_000 });
});

test('after signing out, the landing page offers Sign in first', async ({ page }) => {
  await stubApp(page, { user: USER });
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/\/(login)?$/);
  await page.goto('/');
  const back = page.getByTestId('welcome-back');
  await expect(back.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.locator('#demo-username')).toHaveCount(0);
  await back.getByTestId('welcome-back-new').click();
  await expect(page.locator('#demo-username')).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await back.getByTestId('welcome-back-sign-in').click();
  await expect(page).toHaveURL(/\/login$/);
});
