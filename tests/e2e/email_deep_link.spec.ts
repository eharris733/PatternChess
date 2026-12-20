import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// /training?b=<blunderId>: the emails' "your own position" link opens that one
// position (due or not), like a drill button's `blunderIds` focus; the
// sign-in redirect keeps the query, and a free player past today's limit
// gets the daily-limit sheet instead.

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const LATER = new Date(Date.now() + 5 * 86_400_000).toISOString();

const PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  lichess_username: 'tester',
  created_at: '2026-01-01T00:00:00.000Z',
  timezone: null,
  reveal_before_solve: false,
  autoplay_refutation: false,
  show_answer_on_miss: false,
  commitment_level: 'custom',
  daily_positions_goal: 1,
  daily_games_goal: 0,
};

function tactic(id: string, fen: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    game_id: 'g1',
    kind: 'tactic',
    fen,
    move_number: 1,
    played_move: 'e1d1',
    correct_moves: [{ move: 'g4h5', eval: 900 }],
    eval_before: 900,
    eval_after: -800,
    eval_swing: 1700,
    side_to_move: 'white',
    cycle_number: 1,
    last_drilled_at: PAST,
    next_drill_at: PAST,
    times_correct: 1,
    times_attempted: 1,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'middlegame',
    ...overrides,
  };
}

// Due: the queue's first position. The linked one is not due for days.
const DUE = tactic('t1', '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1');
const LINKED = tactic('t2', '4k3/8/8/2q5/1P6/8/8/4K3 w - - 0 1', { next_drill_at: LATER, correct_moves: [{ move: 'b4c5', eval: 900 }] });

const GAME = {
  id: 'g1',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: '1. e4 e5 *',
  time_control: '600',
  rated: false,
  result: null,
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  user_color: 'white',
};

function sessionsToday(attempted: number) {
  return [
    {
      id: 's0',
      user_id: 'e2e-user',
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      local_date: new Date().toLocaleDateString('en-CA'),
      blunders_attempted: attempted,
      blunders_correct: attempted,
      cycles_completed: 0,
    },
  ];
}

async function stub(page: Page, opts: { attemptedToday?: number } = {}) {
  return stubApp(page, {
    profile: PROFILE,
    blunders: [DUE, LINKED],
    games: [GAME],
    sessions: sessionsToday(opts.attemptedToday ?? 0),
  });
}

test('opens the linked position (not the due queue) and keeps the other query params', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/training?b=t2&utm_source=email');
  await expect(page.getByText('White to play')).toBeVisible();
  await expect(page.getByText('Selected positions · 1 position')).toBeVisible();
  await expect(page).toHaveURL(/\/training\?utm_source=email$/);
  const call = await rec.waitFor('blunders.byIds', (a) => Array.isArray(a.ids));
  expect(call.args.ids).toEqual(['t2']);
  // The linked board, not the due one: the white pawn sits on b4.
  await expect(page.locator('cg-board piece.white.pawn')).toHaveCount(1);
  await expect(page.locator('cg-board piece.black.queen')).toHaveCount(1);
});

test('signed out: the sign-in redirect comes back to the linked position', async ({ page }) => {
  await stub(page);
  let signedIn = false;
  // Registered after stubApp, so it wins until we "sign in".
  await page.route('**/api/auth/get-session', (route) =>
    signedIn ? route.fallback() : route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
  await page.goto('/training?b=t2');
  await expect(page).toHaveURL(/\/login/);
  signedIn = true;
  await page.reload();
  await expect(page.getByText('Selected positions · 1 position')).toBeVisible();
  await expect(page).toHaveURL(/\/training$/);
});

test('a free player past today\'s limit gets the daily-limit sheet, not the drill', async ({ page }) => {
  // The free limit is 20 a day, whatever the plan's own goal is.
  const rec = await stub(page, { attemptedToday: 20 });
  await page.goto('/training?b=t2');
  await expect(page.getByTestId('daily-limit')).toBeVisible();
  await expect(page).toHaveURL(/\/training$/);
  await expect(page.locator('cg-board')).toHaveCount(0);
  expect(rec.callsTo('blunders.byIds')).toHaveLength(0);
});

test('a malformed id is ignored', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/training?b=%3Cscript%3E');
  // Blunders opens straight into today's queue (2026-12-16).
  await expect(page.getByTestId('drill-counter')).toHaveText('1 left');
  expect(rec.callsTo('blunders.byIds')).toHaveLength(0);
});
