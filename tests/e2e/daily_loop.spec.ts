import { expect, test, type Page } from '@playwright/test';
import { stubApp, type RpcRecorder } from './helpers/api';

// The daily loop (retention roadmap Phase 1): commitment level sizes the plan,
// the Play step counts games synced today, banked streak freezes show in the
// sidebar, and a sync that finds new blunders is celebrated on the dashboard.

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');
}

const BASE_PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  avatar_url: null,
  lichess_username: 'tester',
  chesscom_username: null as string | null,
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

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const STARTPOS = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BLUNDERS = [
  { id: 'b1', game_id: 'g1', fen: STARTPOS, move_number: 10, played_move: 'e2e4', correct_moves: [{ move: 'd2d4', eval: 20 }], eval_before: 10, eval_after: -200, eval_swing: 210, side_to_move: 'white', cycle_number: 1, last_drilled_at: PAST, next_drill_at: PAST, times_correct: 1, times_attempted: 1, last_drill_failed: false, created_at: PAST, phase: 'opening', kind: 'tactic' },
];

async function stub(
  page: Page,
  opts: { profile?: Partial<typeof BASE_PROFILE>; gamesToday?: number; drillsToday?: number; supporter?: boolean } = {},
) {
  const gamesToday = opts.gamesToday ?? 0;
  const today = new Date().toLocaleDateString('en-CA');
  const sessions = opts.drillsToday
    ? [{ id: 's1', user_id: 'e2e-user', local_date: today, started_at: new Date().toISOString(), ended_at: null, blunders_attempted: opts.drillsToday, blunders_correct: opts.drillsToday, cycles_completed: 0 }]
    : [];
  const rec = await stubApp(page, {
    profile: { ...BASE_PROFILE, ...opts.profile },
    blunders: BLUNDERS,
    sessions,
    gameCount: 1,
    rpc: {
      'games.playedSince': () => Array.from({ length: gamesToday }, () => new Date().toISOString()),
      'blunders.liveIdsForGames': () => ['fresh-1', 'fresh-2'],
      'supporters.mine': () =>
        opts.supporter
          ? { status: 'active', current_period_end: null, cancel_at_period_end: false, first_supported_at: new Date().toISOString() }
          : null,
    },
  });
  await page.addInitScript(() => {
    // An automatic sync on load would race the stubs; mark it as just done.
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  return rec;
}

/** Patches the page sent through profile.update, in order. */
const profilePatches = (rec: RpcRecorder) => rec.callsTo('profile.update').map((c) => c.args.patch as Record<string, any>);

test('the commitment level sizes the plan and the Play step counts games played today', async ({ page }) => {
  await stub(page, {
    profile: { commitment_level: 'serious', daily_positions_goal: 20, daily_games_goal: 2 },
    gamesToday: 1,
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('commitment-level')).toHaveText("Today's plan · Serious");
  await expect(page.getByTestId('plan-step-train-count')).toHaveText('0/20');
  const playStep = page.getByTestId('plan-step-play');
  // Play comes last, and stays locked until the rest of the plan is done
  // (a lock in place of its 1/2 count).
  await expect(page.locator('[data-plan-step]').last()).toHaveAttribute('data-testid', 'plan-step-play');
  await expect(playStep).toHaveAttribute('data-state', 'locked');
  await expect(playStep.getByText('Unlocks when your plan is done.')).toBeVisible();
  await expect(page.getByTestId('plan-step-play-open')).toBeDisabled();
  // One button starts the next step.
  await expect(page.getByTestId('plan-start')).toHaveText('Start blunders');
});

test('the plan runs Train, Openings, Endgames, Play and always shows every step', async ({ page }) => {
  await stub(page);
  await page.goto('/dashboard');
  const steps = page.locator('[data-plan-step]');
  await expect(steps).toHaveCount(4);
  await expect(steps.nth(0)).toContainText('Blunders');
  await expect(steps.nth(0)).toContainText('0/10');
  // No opening drills or saved endgames yet: the steps still show, idle, with a way in.
  await expect(steps.nth(1)).toHaveAttribute('data-testid', 'plan-step-openings');
  await expect(steps.nth(1)).toHaveAttribute('data-state', 'idle');
  await expect(page.getByTestId('plan-step-openings-open')).toBeEnabled();
  await expect(steps.nth(2)).toHaveAttribute('data-testid', 'plan-step-endgames');
  await expect(steps.nth(2)).toHaveAttribute('data-state', 'idle');
  await expect(steps.nth(3)).toContainText('Play');
});

test('Play unlocks once the rest of the plan is done', async ({ page }) => {
  await stub(page, { drillsToday: 10 });
  await page.goto('/dashboard');
  const playStep = page.getByTestId('plan-step-play');
  await expect(playStep).toHaveAttribute('data-state', 'open');
  // Play happens in the app: the bot ladder, naming the next villain.
  await expect(playStep.getByTestId('play-next-villain')).toContainText('Next: Pawnguin.');
  await expect(page.getByTestId('check-new-games')).toBeVisible();
  await expect(page.getByTestId('plan-done')).toHaveCount(0);
  await page.getByTestId('plan-step-play-open').click();
  await expect(page).toHaveURL(/\/play$/);
});

test('with Lichess and Chess.com both linked, Play goes to the bot ladder and checks both', async ({ page }) => {
  await stub(page, { drillsToday: 10, profile: { chesscom_username: 'tester_cc' } });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester|tester_cc|0|', at: Date.now() }));
  });
  await page.goto('/dashboard');
  const playStep = page.getByTestId('plan-step-play');
  await expect(playStep).toHaveAttribute('data-state', 'open');
  // Games on either site count; Play itself opens the in-app villains.
  await expect(playStep.getByRole('button', { name: 'Check for new games' })).toBeVisible();
  await page.getByTestId('plan-step-play-open').click();
  await expect(page).toHaveURL(/\/play$/);
});

test('a finished plan invites you to keep going instead of saying see you tomorrow', async ({ page }) => {
  await stub(page, { drillsToday: 10, gamesToday: 1 });
  await page.goto('/dashboard');
  // The plan folds into one line; Explore and "Change my plan" follow.
  await expect(page.getByTestId('plan-done')).toContainText("Today's plan is done");
  await expect(page.getByTestId('daily-plan')).toHaveCount(0);
  await expect(page.getByTestId('explore')).toBeVisible();
  await expect(page.getByTestId('change-plan-open')).toBeVisible();
  // Details: the checklist and tomorrow's plan.
  await page.getByTestId('plan-done-toggle').click();
  await expect(page.getByTestId('plan-tomorrow')).toContainText('Tomorrow: 10 blunders');
});

test('a zero-game commitment hides the Play step', async ({ page }) => {
  await stub(page, { profile: { commitment_level: 'custom', daily_positions_goal: 15, daily_games_goal: 0 } });
  await page.goto('/dashboard');
  await expect(page.getByTestId('plan-step-train-count')).toHaveText('0/15');
  await expect(page.getByTestId('plan-step-play')).toHaveCount(0);
});

test('banked freezes keep a streak alive over a missed day and show as snowflakes', async ({ page }) => {
  await stub(page, { profile: { last_drill_local_date: daysAgo(2), streak_freezes: 2 } });
  await page.goto('/dashboard');
  const freezes = page.getByTestId('streak-freezes').first();
  await expect(freezes).toBeVisible();
  await expect(freezes.locator('svg')).toHaveCount(2);
});

test('Prodigy (20 a day) is a free plan since 2026-12-16: it saves without the unlock sheet', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/profile#commitment');
  const picker = page.getByTestId('commitment-picker');
  await expect(picker.getByTestId('commitment-obsessed')).not.toHaveAttribute('data-locked', 'true');
  await picker.getByTestId('commitment-obsessed').click();
  await expect(page.getByTestId('supporter-unlock')).toHaveCount(0);
  await expect(picker.getByTestId('commitment-obsessed')).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => profilePatches(rec).find((p) => p.commitment_level))
    .toEqual({ commitment_level: 'obsessed', daily_positions_goal: 20, daily_games_goal: 2 });
});

test('picking a commitment on /profile saves it', async ({ page }) => {
  const rec = await stub(page, { supporter: true });
  await page.goto('/profile#commitment');
  const picker = page.getByTestId('commitment-picker');
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: /Serious/ }).click();
  await expect(picker.getByRole('button', { name: /Serious/ })).toHaveAttribute('aria-pressed', 'true');
  // Every level describes the whole day, openings and endgames included.
  await expect(picker.getByTestId('commitment-summary')).toHaveText(
    'Your day: 15 blunders, 3 opening reviews, 2 endgames, 1 game.',
  );
  await expect
    .poll(() => profilePatches(rec).find((p) => p.commitment_level))
    .toEqual({ commitment_level: 'serious', daily_positions_goal: 15, daily_games_goal: 1 });
});

// Regression (2026-11-29, "I was Casual, it moved me to Regular"): the pick
// reached the rest of the app only after the write and a profile re-read, so
// starting the plan right away ran on the old Regular profile.
test('a picked commitment drives the plan at once, before the save returns', async ({ page }) => {
  let release!: () => void;
  const saved = new Promise<void>((r) => (release = r));
  await stub(page);
  // Hold the write until the plan is checked, then let stubApp save it.
  await page.route('**/api/rpc/profile.update', async (route) => {
    await saved;
    await route.fallback();
  });
  await page.goto('/profile#commitment');
  const picker = page.getByTestId('commitment-picker');
  await picker.getByTestId('commitment-casual').click();
  await page.getByRole('link', { name: 'Today' }).first().click();
  await expect(page.getByTestId('plan-step-train-count')).toHaveText('0/5');
  release();
  // The server's row agrees once the write lands; nothing flips back.
  await page.waitForTimeout(500);
  await expect(page.getByTestId('plan-step-train-count')).toHaveText('0/5');
});

test('a sync that finds new blunders is celebrated, and Train them now drills them', async ({ page }) => {
  await stub(page);
  await page.goto('/dashboard');
  await expect(page.getByTestId('daily-plan')).toBeVisible();
  await expect(page.getByTestId('fresh-blunders-card')).toHaveCount(0);
  // Simulate what runOneUnlocked records after an incremental sync.
  await page.evaluate(async () => {
    // Import the exact module instance the app loaded (Vite may add ?t=…).
    const url =
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => n.includes('/src/state/syncStore.ts')) ?? '/src/state/syncStore.ts';
    const mod = await import(/* @vite-ignore */ url);
    mod.useSyncStore.setState({ freshFinds: { games: 3, blunders: 5, gameIds: ['g9'], at: 4 } });
  });
  const card = page.getByTestId('fresh-blunders-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('5');
  await card.getByRole('button', { name: 'Train them now' }).click();
  await expect(page).toHaveURL(/\/training/);
});

test('custom numbers save on blur, not per keystroke', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/profile#commitment');
  const picker = page.getByTestId('commitment-picker');
  await picker.getByRole('button', { name: 'Custom' }).click();
  const positions = picker.getByLabel('Blunders per day');
  await positions.fill('');
  await positions.fill('15');
  await positions.press('Enter');
  const goalPatches = () => profilePatches(rec).filter((p) => p.commitment_level === 'custom');
  await expect
    .poll(() => goalPatches().at(-1))
    .toEqual({ commitment_level: 'custom', daily_positions_goal: 15, daily_games_goal: 1 });
  // One save for picking Custom, one for the edit: no per-keystroke writes.
  expect(goalPatches().length).toBe(2);
});

test('reminder emails can be switched off in /profile', async ({ page }) => {
  const rec = await stub(page, { profile: { email_opt_in: true } as Partial<typeof BASE_PROFILE> });
  await page.goto('/profile');
  const setting = page.getByTestId('email-reminders-setting');
  const box = setting.getByRole('checkbox');
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect.poll(() => profilePatches(rec).find((p) => 'email_opt_in' in p)?.email_opt_in).toBe(false);
});
