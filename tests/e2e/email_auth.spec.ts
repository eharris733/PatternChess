import { expect, test, type Page } from '@playwright/test';
import { stubRpc, stubSession } from './helpers/api';

// Email sign-in (2026-12-03): sign-up ends on "Check your inbox" (the address
// is confirmed before any session), forgot password emails a reset link, and
// the reset page saves the new password. better-auth's endpoints are stubbed.

async function signedOut(page: Page) {
  await stubSession(page, null);
  await stubRpc(page);
}

test('sign-up asks to confirm the address before any session', async ({ page }) => {
  await signedOut(page);
  let body: Record<string, unknown> | null = null;
  await page.route('**/api/auth/sign-up/email', async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: null, user: { id: 'u1' } }) });
  });
  await page.goto('/login');
  await page.getByTestId('email-auth-switch').click();
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-password').fill('correct-horse-1');
  await page.getByTestId('email-auth-submit').click();
  await expect(page.getByTestId('email-auth-sent')).toContainText('ada@example.com');
  expect(body).toMatchObject({ email: 'ada@example.com', password: 'correct-horse-1', callbackURL: '/dashboard' });
  await expect(page).toHaveURL(/\/login/);
});

test('a slow session re-read after sign-up never wipes the message', async ({ page }) => {
  await signedOut(page);
  let signedUp = false;
  await page.route('**/api/auth/get-session*', async (route) => {
    if (signedUp) await new Promise((r) => setTimeout(r, 1500));
    await route.fallback();
  });
  await page.route('**/api/auth/sign-up/email', async (route) => {
    signedUp = true;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: null, user: { id: 'u1' } }) });
  });
  await page.goto('/login');
  await page.getByTestId('email-auth-switch').click();
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-password').fill('correct-horse-1');
  await page.getByTestId('email-auth-submit').click();
  await expect(page.getByTestId('email-auth-sent')).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(page.getByTestId('email-auth-sent')).toContainText('ada@example.com');
});

test('an unconfirmed account trying to log in gets a fresh link', async ({ page }) => {
  await signedOut(page);
  await page.route('**/api/auth/sign-in/email', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' }) }),
  );
  await page.goto('/login');
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-password').fill('correct-horse-1');
  await page.getByTestId('email-auth-submit').click();
  await expect(page.getByTestId('email-auth-sent')).toContainText('ada@example.com');
});

test('a wrong password says so', async ({ page }) => {
  await signedOut(page);
  await page.route('**/api/auth/sign-in/email', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }) }),
  );
  await page.goto('/login');
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-password').fill('wrong-password');
  await page.getByTestId('email-auth-submit').click();
  await expect(page.getByTestId('email-auth-error')).toHaveText('Wrong email or password.');
});

test('magic link and forgot password carry the typed address', async ({ page }) => {
  await signedOut(page);
  let magic: Record<string, unknown> | null = null;
  let reset: Record<string, unknown> | null = null;
  await page.route('**/api/auth/sign-in/magic-link', async (route) => {
    magic = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: true }) });
  });
  await page.route('**/api/auth/request-password-reset', async (route) => {
    reset = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: true }) });
  });
  await page.goto('/login');
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-magic').click();
  await expect(page.getByTestId('email-auth-sent')).toContainText('five minutes');
  expect(magic).toMatchObject({ email: 'ada@example.com', callbackURL: '/dashboard' });

  await page.getByRole('button', { name: 'Use a different email' }).click();
  await page.getByTestId('email-auth-email').fill('ada@example.com');
  await page.getByTestId('email-auth-forgot').click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByRole('textbox')).toHaveValue('ada@example.com');
  await page.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(page.getByTestId('forgot-sent')).toContainText('ada@example.com');
  expect(reset).toMatchObject({ email: 'ada@example.com', redirectTo: '/reset-password' });
});

test('the reset link saves a new password, an expired one offers a new link', async ({ page }) => {
  await signedOut(page);
  let body: Record<string, unknown> | null = null;
  await page.route('**/api/auth/reset-password', async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: true }) });
  });
  await page.goto('/reset-password?token=tok123');
  await page.getByLabel('New password').fill('a-new-password-1');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page).toHaveURL(/\/login\?reset=1/);
  await expect(page.getByTestId('login-reset-done')).toBeVisible();
  expect(body).toEqual({ newPassword: 'a-new-password-1', token: 'tok123' });

  await page.goto('/reset-password?error=INVALID_TOKEN');
  await expect(page.getByTestId('reset-invalid')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask for a new one' })).toHaveAttribute('href', '/forgot-password');
});
