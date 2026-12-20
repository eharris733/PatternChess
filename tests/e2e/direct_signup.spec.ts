import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_PROFILE_ROW, E2E_USER, stubApp, type StubUser } from './helpers/api';

/**
 * A direct sign-up (Google, Lichess, email) gets the same questions as a
 * landing guest (2026-12-19), after "Where do you play?" when it has no
 * username. The import waits for the time controls.
 */
const PGN = '[Event "Rated blitz game"]\n[White "magnus"]\n[Black "x"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0\n';

async function setup(page: Page, opts: { user?: StubUser; lichess?: string } = {}) {
  const imports: string[] = [];
  await page.route('https://lichess.org/api/user/*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'magnus', perfs: { blitz: { games: 1200, rating: 1765 }, rapid: { games: 90, rating: 1840 } } }),
    }),
  );
  await page.route('https://lichess.org/api/user/*/perf/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"percentile":78.8}' }),
  );
  await page.route('https://lichess.org/api/games/user/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/nobody')) return route.fulfill({ status: 404, body: 'Not found' });
    if (url.searchParams.get('max') === '1') return route.fulfill({ status: 200, contentType: 'application/x-chess-pgn', body: PGN });
    imports.push(url.searchParams.get('perfType') ?? '');
    return route.fulfill({ status: 200, contentType: 'application/x-chess-pgn', body: '' });
  });
  await page.route('https://api.chess.com/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  const rec = await stubApp(page, {
    user: { createdAt: new Date().toISOString(), ...(opts.user ?? E2E_USER) },
    profile: { ...DEFAULT_PROFILE_ROW, lichess_username: opts.lichess ?? null, chesscom_username: null, preferred_rated_only: true },
    gameCount: 0,
  });
  return { rec, imports };
}

async function answerTheRest(page: Page) {
  await page.getByTestId('onb-target-next').click();
  await page.getByTestId('onb-minutes-next').click();
  await page.getByTestId('onb-focus-openings').click();
  await page.getByTestId('onb-focus-next').click();
  await expect(page.getByTestId('onb-plan-steps')).toBeVisible();
  await page.getByTestId('onb-plan-start').click({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/training$/);
}

test('a Google sign-up: username screen, then the same questions, then training', async ({ page }) => {
  const { rec, imports } = await setup(page);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByRole('heading', { name: 'Where do you play?' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-label', 'Step 1 of 6');

  // A wrong name is caught here.
  await page.getByTestId('onb-site-username').fill('nobody');
  await page.getByTestId('onb-site-next').click();
  await expect(page.getByTestId('demo-error')).toBeVisible();

  await page.getByTestId('onb-site-username').fill('magnus');
  await page.getByTestId('onb-site-next').click();
  await expect(page.getByRole('heading', { name: 'Which games should we train on?' })).toBeVisible();
  await expect(page.getByTestId('onboarding-player')).toContainText('magnus');

  // Change goes back to the username.
  await page.getByTestId('onboarding-change-username').click();
  await expect(page.getByTestId('onb-site-username')).toHaveValue('magnus');
  await page.getByTestId('onb-site-next').click();

  await expect(page.getByTestId('onb-tc-blitz')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('onb-tc-next').click();
  const patch = (await rec.waitFor('profile.update', (a) => 'lichess_username' in (a.patch ?? {}))).args.patch;
  expect(patch).toEqual({ lichess_username: 'magnus', preferred_rated_only: true, preferred_time_controls: ['blitz'] });
  await expect.poll(() => imports.length).toBeGreaterThan(0);
  await answerTheRest(page);
  // Answered: Today never sends them back.
  await page.goto('/dashboard');
  await expect(page).not.toHaveURL(/\/start/);
});

test('a Lichess sign-up skips the username, and the import waits for the time controls', async ({ page }) => {
  const { imports } = await setup(page, {
    user: { id: 'e2e-user', email: 'magnus@lichess.invalid', name: 'magnus', emailVerified: false },
    lichess: 'magnus',
  });
  await page.goto('/');
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByRole('heading', { name: 'Which games should we train on?' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-label', 'Step 1 of 5');
  await expect(page.getByTestId('onb-tc-blitz')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);
  expect(imports).toHaveLength(0);
  await page.getByTestId('onb-tc-next').click();
  await expect.poll(() => imports.length).toBeGreaterThan(0);
  await answerTheRest(page);
});

test('a reload keeps the place, and the username screen can sign out', async ({ page }) => {
  await setup(page);
  await page.goto('/dashboard');
  await page.getByTestId('onb-site-username').fill('magnus');
  await page.getByTestId('onb-site-next').click();
  await expect(page.getByTestId('onb-tc-next')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('onb-tc-next')).toBeVisible();
  await page.getByTestId('onboarding-change-username').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/');
  await expect(page.getByTestId('welcome-back')).toBeVisible();
});
