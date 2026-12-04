import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_PROFILE_ROW, stubApp, stubRpc, stubSession } from './helpers/api';

// Area A of the 2026-11-22 feedback round: platform logos, the landing
// username check (its errors and the other-site hint), the Lichess email step
// (from the account's second day since 2026-12-03), and the rated-only
// default on the connect step. The username → guest training flow itself is
// in guest_onboarding.spec.ts.

const LICHESS_USER = { id: 'e2e-user', email: 'tester@lichess.invalid', name: 'tester', emailVerified: false };

test.describe('platform logos', () => {
  test('login, landing pills and the connect step show the Lichess and Chess.com marks', async ({ page }) => {
    await stubSession(page, null);
    await stubRpc(page);
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /Continue with Lichess/ }).getByTestId('logo-lichess')).toBeVisible();

    await page.goto('/');
    await expect(page.getByRole('button', { name: /^Lichess$/ }).getByTestId('logo-lichess')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Chess\.com$/ }).getByTestId('logo-chesscom')).toBeVisible();
  });

  test('a new Google account connects with logos beside each field, rated games only by default', async ({ page }) => {
    // A brand-new profile: no usernames, the server's new-account default (rated only).
    const { preferred_rated_only: _omit, ...row } = DEFAULT_PROFILE_ROW;
    await stubApp(page, { profile: { ...row, lichess_username: null, chesscom_username: null, preferred_rated_only: true }, gameCount: 0 });
    await page.goto('/dashboard');
    await expect(page.getByText('Lichess username')).toBeVisible();
    await expect(page.locator('label[for="onboarding-lichess"]').getByTestId('logo-lichess')).toBeVisible();
    await expect(page.locator('label[for="onboarding-chesscom"]').getByTestId('logo-chesscom')).toBeVisible();
    await expect(page.getByLabel('Rated games only')).toBeChecked();
  });

  test('a new account sees the connect step first, never the training explainer before it', async ({ page }) => {
    const { preferred_rated_only: _omit, ...row } = DEFAULT_PROFILE_ROW;
    await stubApp(page, {
      profile: { ...row, lichess_username: null, chesscom_username: null },
      gameCount: 0,
      // A slow count: the dashboard renders under the gate while it loads.
      rpc: { 'games.totalCount': () => new Promise((r) => setTimeout(() => r(0), 1500)) },
    });
    await page.goto('/dashboard');
    // Sample while the count loads (toHaveCount would wait for the gate to win).
    for (let i = 0; i < 12; i++) {
      expect(await page.getByText('How training works').count()).toBe(0);
      await page.waitForTimeout(100);
    }
    await expect(page.getByText('Lichess username')).toBeVisible();
    await expect(page.getByText('How training works')).toHaveCount(0);
  });
});

const YESTERDAY = new Date(Date.now() - 36 * 3600_000).toISOString();

test('a new Lichess sign-in trains on its first day without the email step', async ({ page }) => {
  await stubApp(page, {
    user: { ...LICHESS_USER, createdAt: new Date().toISOString() },
    profile: { ...DEFAULT_PROFILE_ROW, lichess_username: 'tester', contact_email: null, email_opt_in: false },
    gameCount: 0,
  });
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/training/);
  await expect(page.getByTestId('onboarding-email')).toHaveCount(0);
});

test('from its second day, a Lichess account adds an email and waits for its confirmation', async ({ page }) => {
  const rec = await stubApp(page, {
    user: { ...LICHESS_USER, createdAt: YESTERDAY },
    profile: { ...DEFAULT_PROFILE_ROW, lichess_username: 'tester', contact_email: null, email_opt_in: false },
    gameCount: 0,
  });
  await page.goto('/dashboard');
  const step = page.getByTestId('onboarding-email');
  await expect(step.getByRole('heading', { name: 'Where should we send your daily plan?' })).toBeVisible();
  await expect(step).toContainText('Signed in with Lichess as tester');
  await expect(page.getByTestId('first-import')).toHaveCount(0);

  await step.getByLabel('Email address').fill('newplayer@example.com');
  await step.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('onboarding-email-check')).toContainText('newplayer@example.com');
  expect(rec.callsTo('profile.update').some((c) => (c.args.patch as Record<string, unknown>).contact_email === 'newplayer@example.com')).toBe(true);
  // Nothing opens until the address is confirmed.
  await expect(page.getByTestId('first-import')).toHaveCount(0);
});

// --- landing username check ---------------------------------------------------

const CORS = { 'Access-Control-Allow-Origin': '*' };

test('a Lichess miss finds the name on Chess.com and switches with one click', async ({ page }) => {
  await stubSession(page, null);
  await stubRpc(page);
  await page.route('https://lichess.org/api/games/user/**', (route) => route.fulfill({ status: 404, body: '', headers: CORS }));
  await page.route('https://api.chess.com/pub/player/chesscomfan', (route) =>
    route.fulfill({ json: { username: 'chesscomfan' }, headers: CORS }),
  );
  let archivesRequested = false;
  await page.route('https://api.chess.com/pub/player/chesscomfan/games/archives', (route) => {
    archivesRequested = true;
    return route.fulfill({ json: { archives: [] }, headers: CORS });
  });
  await page.route('https://lichess.org/api/user/**', (route) => route.fulfill({ status: 404, body: '', headers: CORS }));

  await page.goto('/');
  await page.locator('#demo-username').fill('chesscomfan');
  await page.getByTestId('guest-start').click();

  const error = page.getByTestId('demo-error');
  await expect(error).toHaveAttribute('data-code', 'not-found');
  const alt = page.getByTestId('demo-alternative');
  await expect(alt).toContainText('Found "chesscomfan" on Chess.com.');
  await alt.getByRole('button', { name: 'Use Chess.com' }).click();

  await expect(page.getByRole('button', { name: /^Chess\.com$/ })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => archivesRequested).toBe(true);
  // No games there either: a clear message and a way to try another name.
  await expect(error).toHaveAttribute('data-code', 'no-games');
  await expect(error).toContainText('No recent games');
  await expect(error.getByRole('button', { name: 'Try a different username' })).toBeVisible();
  // Nobody becomes a guest for a name with no games.
  await expect(page).toHaveURL(/\/$/);
});

test('when the site fails, the error offers to try again', async ({ page }) => {
  await stubSession(page, null);
  await stubRpc(page);
  await page.route('https://lichess.org/api/games/user/**', (route) => route.abort('connectionfailed'));

  await page.goto('/');
  await page.locator('#demo-username').fill('e2eplayer');
  await page.getByTestId('guest-start').click();

  const error = page.getByTestId('demo-error');
  await expect(error).toHaveAttribute('data-code', 'network');
  await expect(error).toContainText("Couldn't load your games");
  await expect(error).toContainText("We couldn't reach Lichess.");
  await expect(error.getByRole('button', { name: 'Try again' })).toBeVisible();
});
