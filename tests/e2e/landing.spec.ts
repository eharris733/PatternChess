import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { rpcError, stubRpc, stubSession } from './helpers/api';

// Signed out, with no API server: get-session answers null and RPCs get the
// empty defaults.
test.beforeEach(async ({ page }) => {
  await stubSession(page, null);
  await stubRpc(page);
});

test.describe('landing page', () => {
  test('renders public landing at / with brand, auth CTAs, hero, demo input, how-it-works, footer', async ({
    page,
  }) => {
    await page.goto('/');

    // Brand lockup in the top bar (PatternChess aria-label exists on BrandMark + outer wrappers — match by role=img).
    await expect(page.getByRole('img', { name: /PatternChess/i }).first()).toBeVisible();

    // Auth CTAs both link to /login.
    const loginLink = page.getByRole('link', { name: /^Log in$/i });
    const signupLink = page.getByRole('link', { name: /^Sign up free$/i });
    await expect(loginLink).toBeVisible();
    await expect(signupLink).toBeVisible();
    await expect(loginLink).toHaveAttribute('href', '/login');
    await expect(signupLink).toHaveAttribute('href', '/login');

    // Hero headline.
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Stop procrastinating your improvement/i);

    // Username input + platform toggle.
    await expect(page.getByPlaceholder(/ENTER USERNAME/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Lichess$/i, exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Chess\.com$/i, exact: false })).toBeVisible();

    // Submit button.
    await expect(page.getByRole('button', { name: /^Train my blunders/i })).toBeVisible();

    // "How it works" section heading.
    await expect(page.getByRole('heading', { name: /How it works/i })).toBeVisible();

    // Footer placeholder links.
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: /^Privacy$/i })).toBeVisible();
    await expect(footer.getByRole('link', { name: /^Terms$/i })).toBeVisible();

    // About-the-creator section is present.
    await expect(page.getByRole('heading', { name: /Why I built this/i })).toBeVisible();
  });

  test('clicking Log in navigates to /login', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('toggling platform pill updates aria-pressed', async ({ page }) => {
    await page.goto('/');
    const lichess = page.getByRole('button', { name: /^Lichess$/i });
    const chesscom = page.getByRole('button', { name: /^Chess\.com$/i });
    await expect(lichess).toHaveAttribute('aria-pressed', 'true');
    await chesscom.click();
    await expect(chesscom).toHaveAttribute('aria-pressed', 'true');
    await expect(lichess).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('landing social proof', () => {
  const stats = JSON.parse(readFileSync('src/generated/landingStats.json', 'utf8')) as {
    positionsReviewed: number;
    eloGained: number;
    eloRule?: number;
  };
  const board = JSON.parse(readFileSync('src/generated/landingLeaderboard.json', 'utf8')) as {
    rows: { label: string }[];
  };
  const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n);

  test('RPC errors keep the build-time snapshot (no empty card, no missing board)', async ({ page }) => {
    await stubRpc(page, {
      'landing.stats': () => rpcError(500),
      'leaderboard.public': () => rpcError(500),
    });
    const answered = page.waitForResponse((r) => r.url().includes('/api/rpc/landing.stats'));
    await page.goto('/');
    // The real number at once, not a 0 counting up.
    await expect(page.getByTestId('social-reviewed')).toHaveText(fmt(stats.positionsReviewed));
    await expect(page.getByTestId('social-elo')).toHaveText(`+${fmt(stats.eloGained)}`);
    await answered;
    await page.waitForTimeout(300);
    await expect(page.getByTestId('social-reviewed')).toHaveText(fmt(stats.positionsReviewed));
    if (board.rows.length >= 3) {
      await expect(page.getByText(board.rows[0].label, { exact: true })).toBeVisible();
    }
  });

  test('a lower live total never replaces the snapshot; a higher one does', async ({ page }) => {
    let reviewed = Math.floor(stats.positionsReviewed / 2);
    await stubRpc(page, {
      'landing.stats': () => ({
        positionsReviewed: reviewed,
        eloGained: stats.eloGained + 10,
        eloRule: stats.eloRule,
        computedAt: 'now',
      }),
    });
    await page.goto('/');
    await expect(page.getByTestId('social-elo')).toHaveText(`+${fmt(stats.eloGained + 10)}`);
    await expect(page.getByTestId('social-reviewed')).toHaveText(fmt(stats.positionsReviewed));

    reviewed = stats.positionsReviewed + 25;
    await page.reload();
    await expect(page.getByTestId('social-reviewed')).toHaveText(fmt(stats.positionsReviewed + 25));
  });

  test('a short live leaderboard keeps the snapshot board', async ({ page }) => {
    test.skip(board.rows.length < 3, 'snapshot board is hidden');
    // The default stub answers leaderboard.public with no rows.
    const answered = page.waitForResponse((r) => r.url().includes('/api/rpc/leaderboard.public'));
    await page.goto('/');
    await answered;
    await page.waitForTimeout(300);
    await expect(page.getByText(board.rows[0].label, { exact: true })).toBeVisible();
  });
});
