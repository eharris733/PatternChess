import { expect, test, type Page } from '@playwright/test';
import { stubApp, type RpcHandlers } from './helpers/api';

// Drives the dashboard as an *established* user (linked account + catalogued
// blunders) so the cards gated behind `!isFirstRun` actually render — the
// shared visual.spec stub is a brand-new user, so it can't cover these.

const PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  avatar_url: null,
  lichess_username: 'tester', // a linked account -> not first-run
  chesscom_username: null,
  preferred_rated_only: false,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  created_at: new Date().toISOString(),
  current_streak_days: 3,
  longest_streak_days: 8,
  last_drill_local_date: null,
  timezone: null,
  board_theme: 'default',
};

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const STARTPOS = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
// Three positions across ladder rungs: cycle 1, cycle 2, and a fresh one.
const BLUNDERS = [
  { id: 'b1', game_id: 'g1', fen: STARTPOS, move_number: 10, played_move: 'e2e4', correct_moves: [{ move: 'd2d4', eval: 20 }], eval_before: 10, eval_after: -200, eval_swing: 210, side_to_move: 'white', cycle_number: 1, last_drilled_at: PAST, next_drill_at: PAST, times_correct: 1, times_attempted: 1, last_drill_failed: false, created_at: PAST, phase: 'opening' },
  { id: 'b2', game_id: 'g1', fen: STARTPOS, move_number: 20, played_move: 'g1f3', correct_moves: [{ move: 'b1c3', eval: 15 }], eval_before: 5, eval_after: -180, eval_swing: 185, side_to_move: 'white', cycle_number: 2, last_drilled_at: PAST, next_drill_at: PAST, times_correct: 2, times_attempted: 2, last_drill_failed: false, created_at: PAST, phase: 'middlegame' },
  { id: 'b3', game_id: 'g1', fen: STARTPOS, move_number: 30, played_move: 'f1c4', correct_moves: [{ move: 'd2d4', eval: 0 }], eval_before: 0, eval_after: -150, eval_swing: 150, side_to_move: 'white', cycle_number: 0, last_drilled_at: null, next_drill_at: PAST, times_correct: 0, times_attempted: 0, last_drill_failed: false, created_at: PAST, phase: 'endgame' },
];

// Same vault, but nothing drilled yet — the explainer only shows before the first drill.
const UNDRILLED_BLUNDERS = BLUNDERS.map((b) => ({
  ...b,
  cycle_number: 0,
  last_drilled_at: null,
  times_correct: 0,
  times_attempted: 0,
}));

async function stubRichAuth(
  page: Page,
  opts: { drillsToday?: number; blunders?: typeof BLUNDERS; rpc?: RpcHandlers } = {},
) {
  const drillsToday = opts.drillsToday ?? 0;
  const today = new Date().toLocaleDateString('en-CA');
  const sessions =
    drillsToday > 0
      ? [
          {
            id: 's1',
            user_id: 'e2e-user',
            started_at: new Date().toISOString(),
            ended_at: new Date().toISOString(),
            local_date: today,
            blunders_attempted: drillsToday,
            blunders_correct: drillsToday,
            cycles_completed: 0,
          },
        ]
      : [];
  return stubApp(page, {
    profile: PROFILE,
    blunders: opts.blunders ?? BLUNDERS,
    sessions,
    gameCount: 3,
    rpc: {
      'sessions.hasToday': (a) => sessions.some((s) => s.local_date === a.localDate),
      ...opts.rpc,
    },
  });
}

const MOTIFS = {
  'stats.motifCounts': () => ({ counts: { defensiveMistake: 60, missedFork: 12, allowedPin: 4 }, tagged: 80, untagged: 0, total: 80 }),
};

test('the dashboard is the workout, then your game in rows, then Explore', async ({ page }) => {
  await stubRichAuth(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  await expect(page.getByTestId('daily-plan')).toBeVisible();
  await expect(page.getByTestId('plan-start')).toBeVisible();
  const top = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
  await expect(page.getByTestId('row-progress')).toBeVisible();
  expect(await top('daily-plan')).toBeLessThan(await top('your-game'));
  expect(await top('your-game')).toBeLessThan(await top('explore'));
  // Everything starts closed: no charts until a row is opened.
  await expect(page.locator('[data-testid^="row-"][data-testid$="-detail"]')).toHaveCount(0);

  await page.getByTestId('row-progress-toggle').click();
  const progress = page.getByTestId('row-progress-detail');
  // One meter (audit 3.8): the rank block, no separate path meter.
  await expect(progress.getByTestId('rank-progress')).toBeVisible();
  await expect(progress.getByTestId('path-trained')).toHaveCount(0);
  // The mastery ladder uses the shared labels.
  await expect(progress.getByTestId('ladder-bars')).toContainText('New');
  await expect(progress.getByTestId('ladder-bars')).toContainText('Mastered');
  await expect(progress.getByTestId('rank-line')).toHaveText('Peasant');
  await expect(progress.getByTestId('rank-next')).toHaveText('Next: Page');
  await expect(progress.getByTestId('rank-needs')).toHaveText('25 more positions · 2 more days trained');
  // The knight card says the rank; the row says what's in the vault.
  await expect(page.getByTestId('row-progress-toggle')).toContainText('3 positions in your vault');
  await expect(page.getByTestId('knight-hero-rank-name')).toHaveText('Peasant');
  await expect(page.getByTestId('knight-hero-next')).toHaveText('25 positions to Page');
  await page.getByTestId('row-progress-toggle').click();
  await expect(progress).toHaveCount(0);
});

test('one row is open at a time', async ({ page }) => {
  await stubRichAuth(page, { rpc: MOTIFS });
  await page.goto('/dashboard');
  await page.getByTestId('row-tactics-toggle').click();
  await expect(page.getByTestId('row-tactics-detail')).toBeVisible();
  await page.getByTestId('row-progress-toggle').click();
  await expect(page.getByTestId('row-progress-detail')).toBeVisible();
  await expect(page.getByTestId('row-tactics-detail')).toHaveCount(0);
});

test('default board uses the soft tan, not the garish gold', async ({ page }) => {
  await stubRichAuth(page);
  await page.goto('/dashboard');
  const light = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--board-light').trim().toLowerCase(),
  );
  const dark = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--board-dark').trim().toLowerCase(),
  );
  expect(light).toBe('#f0d9b5');
  expect(dark).toBe('#c0ad90');
});

test('picking a theme persists across a reload', async ({ page }) => {
  await stubRichAuth(page);
  await page.goto('/profile');
  await page.getByTestId('look-theme-toggle').click();
  await page.getByRole('button', { name: /Green/i }).click();
  expect(await page.evaluate(() => localStorage.getItem('patternchess.boardTheme'))).toBe('green');
  await page.reload();
  // The device's stored choice wins — AuthProvider must not revert it to the
  // profile's default theme.
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('green');
});

test('a new player sees the plan on the dashboard, with no explainer card', async ({ page }) => {
  await stubRichAuth(page, { blunders: UNDRILLED_BLUNDERS });
  await page.goto('/dashboard');
  await expect(page.getByTestId('daily-plan')).toBeVisible();
  await expect(page.getByText('How training works')).toHaveCount(0);
});

test('rows without enough games yet stay away', async ({ page }) => {
  await stubRichAuth(page, { blunders: UNDRILLED_BLUNDERS });
  await page.goto('/dashboard');
  await expect(page.getByTestId('row-progress')).toBeVisible();
  for (const id of ['tactics', 'winning', 'time']) await expect(page.getByTestId(`row-${id}`)).toHaveCount(0);
  // Headings use Inter, not uppercase JetBrains Mono.
  const font = await page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el));
  expect(font.fontFamily).toContain('Inter');
  expect(font.textTransform).toBe('none');
});

test('the train step checks off after the daily goal is met, button stays', async ({ page }) => {
  await stubRichAuth(page, { drillsToday: 12 });
  await page.goto('/dashboard');
  // 12/10 drills today — the step is complete (capped at the goal), and the
  // Train button must remain available.
  await expect(page.getByTestId('plan-step-train')).toHaveAttribute('data-state', 'done');
  // Endgames and Play are still open, so the one button moves on.
  await expect(page.getByTestId('plan-step-train-count')).toHaveText('Done');
  await expect(page.getByTestId('plan-start')).toHaveText('Continue: endgames');
  await expect(page.getByTestId('plan-step-train-open')).toBeEnabled();
});

test('a reload paints the dashboard from the IndexedDB cache while the network catches up', async ({
  page,
}) => {
  const games = [1, 2, 3].map((n) => ({
    id: `g${n}`,
    platform: 'lichess',
    username: 'tester',
    opponent: `rival${n}`,
    time_control: '600+0',
    rated: true,
    result: '1-0',
    played_at: PAST,
    created_at: PAST,
    analyzed_at: PAST,
    eco: null,
    opening_name: null,
    opening_family: null,
    opening_classified_at: PAST,
    user_color: 'white',
    user_rating: 1500,
    opponent_rating: 1500,
    total_plies: 80,
    parsed_metadata_at: null,
  }));
  // The first load serves the games; once `hang` is set every later
  // games.list stays pending, so anything on screen must come from the
  // persisted cache.
  let hang = false;
  await stubRichAuth(page, {
    rpc: { 'games.list': () => (hang ? new Promise(() => {}) : games) },
  });

  await page.goto('/vault?tab=games');
  await expect(page.getByText('rival1')).toBeVisible();
  // Writes are throttled (1s); let the snapshot land.
  await page.waitForTimeout(1500);

  hang = true;
  await page.reload();
  // Restored rows keep real Dates: the vault formats them without crashing.
  await expect(page.getByText('rival1')).toBeVisible();
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('the Tactics row names what your games show, and practises it', async ({ page }) => {
  await stubRichAuth(page, { rpc: MOTIFS });
  await page.goto('/dashboard');
  const row = page.getByTestId('row-tactics');
  // "Defensive mistake" is the catch-all, so the named tactic leads.
  await expect(row).toContainText('Missed fork: 12 times');
  await page.getByTestId('row-tactics-toggle').click();
  await expect(row.getByTestId('motif-defensiveMistake')).toContainText('60');
  await row.getByTestId('row-practice').click();
  await expect(page).toHaveURL(/\/training/);
});
