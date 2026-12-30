import { expect, test, type Page } from '@playwright/test';
import { E2E_USER, stubApp } from './helpers/api';
import { ADMIN_EMAILS } from '../../src/auth/admin';

// /path shipped on 2026-11-22 (RELEASED.path); signing in as an admin changes nothing here.
const ADMIN_USER = { ...E2E_USER, email: ADMIN_EMAILS[0] };

// The progression ladder: /path counts lifetime first-attempt positions (the
// daily goal's count, summed over every session), the daily
// plan shows the next unlock, and supporters can open every rung.

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');
}

const BASE_PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  avatar_url: null,
  lichess_username: 'tester',
  chesscom_username: null,
  preferred_rated_only: false,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  created_at: new Date().toISOString(),
  current_streak_days: 9,
  longest_streak_days: 9,
  last_drill_local_date: daysAgo(1),
  timezone: null,
  board_theme: 'default',
  commitment_level: 'regular',
  daily_positions_goal: 10,
  daily_games_goal: 1,
  streak_freezes: 0,
};



async function stub(
  page: Page,
  opts: { signedIn?: boolean; supporter?: Record<string, unknown> | null; opens?: number; profile?: Record<string, unknown>; solved?: number } = {},
) {
  const solved = opts.solved ?? 0;
  // The path counts first-attempt positions like the daily goal: the sum of
  // training_sessions.blunders_attempted (profile.trainingTotals → positions).
  // Two past sessions, so the total is cumulative rather than one day's count.
  const first = Math.floor(solved / 2);
  const sessions = solved
    ? [
        { id: 's1', local_date: daysAgo(2), started_at: new Date().toISOString(), ended_at: null, blunders_attempted: first, blunders_correct: first, cycles_completed: 0 },
        { id: 's2', local_date: daysAgo(1), started_at: new Date().toISOString(), ended_at: null, blunders_attempted: solved - first, blunders_correct: 0, cycles_completed: 0 },
      ]
    : [];
  const rec = await stubApp(page, {
    user: (opts.signedIn ?? true) ? ADMIN_USER : null,
    profile: { ...BASE_PROFILE, email_opt_in: true, app_opens: (opts.opens ?? 1) - 1, ...opts.profile },
    blunders: [],
    sessions,
    gameCount: 1,
    rpc: {
      'profile.bumpAppOpen': () => opts.opens ?? 1,
      'supporters.mine': () => opts.supporter ?? null,
    },
  });
  // Article bodies (functions/api/articles): this user is not a supporter.
  await page.route('**/api/articles/**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not found' }) }),
  );
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  return rec;
}

const ACTIVE = { status: 'active', current_period_end: null, cancel_at_period_end: false, first_supported_at: new Date().toISOString() };

test('the path on the dashboard counts positions trained and marks reached, next and locked rungs', async ({ page }) => {
  await stub(page, { solved: 30 });
  await page.goto('/path');
  await expect(page.getByTestId('path-trained').getByText('30 positions trained')).toBeVisible();
  await expect(page.getByTestId('row-progress-toggle')).toContainText('20 positions to your next reward');
  const rungs = page.getByTestId('path-rung');
  await expect(rungs).toHaveCount(9);
  await expect(rungs.nth(0)).toHaveAttribute('data-state', 'reached');
  await expect(rungs.nth(1)).toHaveAttribute('data-state', 'reached');
  await expect(rungs.nth(2)).toHaveAttribute('data-state', 'next');
  await expect(rungs.nth(3)).toHaveAttribute('data-state', 'locked');
  await expect(page.getByRole('link', { name: 'Open every step' })).toBeVisible();
});

// The plan's "Next unlock" row was removed on 2026-12-16 (review, item 4): a rung
// crossed today shows on the plan-done summary's "New today" line instead.

test('supporters are not pitched on the path', async ({ page }) => {
  await stub(page, { solved: 30, supporter: ACTIVE });
  await page.goto('/path');
  await expect(page.getByTestId('path-trained').getByText('30 positions trained')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open every step' })).toHaveCount(0);
});

test('old /path links open the path on the dashboard; the row starts closed', async ({ page }) => {
  await stubApp(page, { user: E2E_USER });
  await page.goto('/path');
  await expect(page).toHaveURL(/\/dashboard#path$/);
  await expect(page.getByTestId('path-card')).toBeInViewport();
  await expect(page.getByTestId('path-rungs')).toBeVisible();
  await page.goto('/dashboard');
  await page.reload();
  await expect(page.getByTestId('row-progress')).toBeVisible();
  await expect(page.getByTestId('path-card')).toHaveCount(0);
  await page.getByTestId('row-progress-toggle').click();
  await expect(page.getByTestId('path-rungs')).toHaveCount(0);
  await page.getByTestId('path-toggle').click();
  await expect(page.getByTestId('path-rungs')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Path', exact: true })).toHaveCount(0);
});

test('each rung lists its rewards', async ({ page }) => {
  await stub(page, { solved: 30 });
  await page.goto('/path');
  const rungs = page.getByTestId('path-rung');
  // Themes and pieces are bought with gold now (2026-12-30): rungs keep avatar items and freezes.
  await expect(rungs.nth(0)).not.toContainText('Walnut theme');
  await expect(rungs.nth(2)).toContainText('A streak freeze');
});

test('an unknown article slug says so', async ({ page }) => {
  await stub(page, { solved: 30 });
  await page.goto('/path/no-such-article');
  await expect(page.getByText("That article doesn't exist.")).toBeVisible();
});
