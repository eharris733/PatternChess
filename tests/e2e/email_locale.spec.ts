import { expect, test } from '@playwright/test';
import { stubApp } from './helpers/api';

// Email v2: the app language follows the player into their emails
// (profiles.locale via profile.update), and an email link's ?ev=<sendId> is
// read once at boot (PostHog email_open_app; inert under automation) and
// removed from the address bar.

const PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  lichess_username: 'tester',
  chesscom_username: null,
  commitment_level: 'regular',
  daily_positions_goal: 10,
  daily_games_goal: 1,
};

async function stub(page: Parameters<typeof stubApp>[0], profile: Record<string, unknown>) {
  const rpc = await stubApp(page, { profile, gameCount: 1 });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  return rpc;
}

const localeWrites = (rpc: Awaited<ReturnType<typeof stub>>) =>
  rpc.callsTo('profile.update').filter((c) => 'locale' in ((c.args as { patch?: object }).patch ?? {}));

test('saves the language once after sign-in when the profile has none, then on every pick', async ({ page }) => {
  const rpc = await stub(page, PROFILE);
  await page.goto('/profile#language');
  await expect(page.getByTestId('language-setting')).toBeVisible();
  await rpc.waitFor('profile.update', (a) => a.patch?.locale === 'en');

  await page.getByTestId('language-es').click();
  await rpc.waitFor('profile.update', (a) => a.patch?.locale === 'es');
  await page.getByTestId('language-pt').click();
  await rpc.waitFor('profile.update', (a) => a.patch?.locale === 'pt');
  expect(localeWrites(rpc).map((c) => (c.args as { patch: { locale: string } }).patch.locale)).toEqual(['en', 'es', 'pt']);
});

test('never overwrites a language saved from another device', async ({ page }) => {
  const rpc = await stub(page, { ...PROFILE, locale: 'es' });
  await page.goto('/profile#language');
  await expect(page.getByTestId('language-setting')).toBeVisible();
  await expect(page.getByTestId('language-en')).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(500);
  expect(localeWrites(rpc)).toEqual([]);
});

test('an email link drops ?ev= and keeps the rest of the URL', async ({ page }) => {
  await stub(page, { ...PROFILE, locale: 'en' });
  await page.goto('/dashboard?utm_source=email&utm_medium=email&utm_campaign=daily_plan&utm_content=train&ev=42');
  await expect(page.getByTestId('daily-plan')).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname).toBe('/dashboard');
  expect(url.searchParams.has('ev')).toBe(false);
  expect(url.searchParams.get('utm_campaign')).toBe('daily_plan');
});
