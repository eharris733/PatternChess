import { expect, test, type Page } from '@playwright/test';
import { E2E_USER, stubApp } from './helpers/api';

/**
 * Guest onboarding (2026-12-03): a landing visitor types a username, becomes a
 * better-auth anonymous account and trains their own positions right away;
 * after GUEST_FREE_POSITIONS (5) the sign-up wall asks for an account. The
 * import is stubbed (Lichess answers one game for the existence check and none
 * for the sync), so the queue comes from seeded positions.
 */

const PAST = new Date(Date.now() - 86_400_000).toISOString();
// White to play with the black queen en prise: gxh5 is the only good move.
const FREE_QUEEN = '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1';
const PGN = '[Event "Rated blitz game"]\n[White "magnus"]\n[Black "x"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0\n';

const GAME = {
  id: 'g1',
  user_id: 'e2e-guest',
  platform: 'lichess',
  username: 'magnus',
  opponent: 'x',
  pgn: PGN,
  external_game_id: 'abc12345',
  played_at: PAST,
  user_color: 'white',
  result: '1-0',
};

const positions = Array.from({ length: 7 }, (_, i) => ({
  id: `p${i}`,
  game_id: 'g1',
  kind: 'tactic',
  fen: FREE_QUEEN,
  move_number: 10 + i,
  played_move: 'e1d1',
  correct_moves: [{ move: 'g4h5', eval: 900 }],
  eval_before: 900,
  eval_after: -800,
  eval_swing: 60 - i,
  side_to_move: 'white',
  cycle_number: 0,
  last_drilled_at: null,
  next_drill_at: PAST,
  times_correct: 0,
  times_attempted: 0,
  last_drill_failed: false,
  created_at: PAST,
  phase: 'middlegame',
}));

async function setup(
  page: Page,
  extra: Record<string, unknown>[] = [],
  tactics = positions.length,
  opts: { knight?: 'knight' | 'none'; gold?: number } = {},
) {
  // The knight-before-the-wall test (src/lib/experiments.ts): pin the arm, default without.
  const arm = opts.knight ?? 'none';
  await page.addInitScript((v) => localStorage.setItem('pc:exp:knight-before-wall:e2e-guest', v), arm);
  // The time-control step reads the player's ratings; Lichess's percentile pins "Top N%".
  await page.route('https://lichess.org/api/user/magnus', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'magnus',
        perfs: {
          bullet: { games: 300, rating: 1810 },
          blitz: { games: 1200, rating: 1765 },
          rapid: { games: 90, rating: 1840 },
          classical: { games: 0, rating: 1500, prov: true },
        },
      }),
    }),
  );
  await page.route('https://lichess.org/api/user/magnus/perf/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ percentile: 78.8 }) }),
  );
  // Lichess: one game for the landing check (max=1), nothing for the import.
  await page.route('https://lichess.org/api/games/user/**', (route) => {
    const max = new URL(route.request().url()).searchParams.get('max');
    return route.fulfill({ status: 200, contentType: 'application/x-chess-pgn', body: max === '1' ? PGN : '' });
  });
  const blunders = [...extra, ...positions.slice(0, tactics).map((p) => ({ ...p }))];
  return stubApp(page, {
    user: null,
    profile: {
      id: 'e2e-guest',
      display_name: null,
      lichess_username: null,
      chesscom_username: null,
      created_at: new Date().toISOString(),
      autoplay_refutation: false,
      show_answer_on_miss: false,
      reveal_before_solve: false,
      leaderboard_opt_out: true,
    },
    games: [GAME],
    blunders,
    rpc: {
      'gold.state': () => ({ balance: opts.gold ?? 0, rank: 1, paid: [] }),
      'blunders.updateAfterDrill': (a) => {
        const row = blunders.find((b) => b.id === a.id);
        if (row) Object.assign(row, a.patch ?? {});
        return null;
      },
      'sessions.create': (a) => ({
        id: 's1',
        user_id: 'e2e-guest',
        started_at: new Date().toISOString(),
        ended_at: null,
        local_date: a.localDate,
        blunders_attempted: 0,
        blunders_correct: 0,
        cycles_completed: 0,
      }),
    },
  });
}

async function dragMove(page: Page, from: { file: number; rank: number }, to: { file: number; rank: number }) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = await board.boundingBox();
  expect(box).not.toBeNull();
  const { x, y, width } = box!;
  const sq = width / 8;
  await page.mouse.move(x + sq * from.file + sq / 2, y + sq * (8 - from.rank) + sq / 2);
  await page.mouse.down();
  await page.mouse.move(x + sq * to.file + sq / 2, y + sq * (8 - to.rank) + sq / 2, { steps: 8 });
  await page.mouse.up();
}

/** Landing username → the onboarding questions (defaults, nothing skipped) → the first drill. */
async function startAsGuest(page: Page) {
  await page.goto('/');
  await page.locator('#demo-username').fill('magnus');
  await page.getByTestId('guest-start').click();
  await expect(page).toHaveURL(/\/start/, { timeout: 15_000 });
  // Blitz is pre-selected: the most played time control.
  await expect(page.getByTestId('onb-tc-blitz')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('onb-tc-next').click();
  await page.getByTestId('onb-target-next').click();
  await page.getByTestId('onb-minutes-next').click();
  await page.getByTestId('onb-focus-next').click();
  await page.getByTestId('onb-plan-start').click();
  await expect(page).toHaveURL(/\/training/, { timeout: 15_000 });
  await expect(page.getByTestId('guest-app-shell')).toBeVisible();
  // The first-drill tutorial covers the page until it's read or skipped.
  await page.getByTestId('drill-walkthrough-skip').click({ timeout: 15_000 });
  await expect(page.getByTestId('drill-walkthrough')).toHaveCount(0);
}

async function solveFive(page: Page, next: () => Promise<void>) {
  for (let i = 0; i < 5; i++) {
    await expect(page.getByTestId('guest-progress')).toHaveText(`${i}/5`, { timeout: 15_000 });
    await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 }); // gxh5
    await expect(page.getByTestId('drill-solved').first()).toBeVisible();
    await next();
  }
}

test('username → guest training → the sign-up wall after five positions', async ({ page }) => {
  const rpc = await setup(page);
  await startAsGuest(page);
  // The guest points at the username, rated games only.
  const patch = (await rpc.waitFor('profile.update', (a) => 'lichess_username' in (a.patch ?? {}))).args.patch;
  expect(patch).toMatchObject({ lichess_username: 'magnus', preferred_rated_only: true });

  await solveFive(page, () => page.keyboard.press('Space'));

  const wall = page.getByTestId('guest-wall');
  await expect(wall).toBeVisible();
  await expect(page.getByTestId('guest-knight')).toHaveCount(0); // the arm without the knight
  // What signing up keeps, and the server-backed solved count.
  await expect(wall.getByRole('heading', { name: 'Save your 5 positions' })).toBeVisible();
  await expect(page.getByTestId('guest-wall-found')).toContainText('Sign up to keep them and your plan.');
  await expect(page.getByTestId('guest-wall-found')).toHaveAttribute('data-solved', '5');
  await expect(page.getByTestId('guest-wall-google')).toBeVisible();
  await expect(page.getByTestId('guest-wall-lichess')).toBeVisible();
  await expect(page.getByTestId('guest-wall-close')).toHaveCount(0); // no skip
  // Email sign-up one tap away, sign-in one switch further.
  await page.getByTestId('guest-wall-email').click();
  const form = page.getByTestId('email-auth-form');
  await expect(form).toHaveAttribute('data-mode', 'signup');
  await page.getByTestId('email-auth-switch').click();
  await expect(form).toHaveAttribute('data-mode', 'signin');
});

test('knight arm: "Make your knight" after five positions, then a wall that saves it', async ({ page }) => {
  const rpc = await setup(page, [], positions.length, { knight: 'knight', gold: 40 });
  await startAsGuest(page);
  await solveFive(page, () => page.keyboard.press('Space'));

  const step = page.getByTestId('guest-knight');
  await expect(step).toBeVisible();
  await expect(page.getByTestId('guest-knight-earned')).toHaveText('5 positions, 40 gold. This is who earns it.');
  await expect(page.getByTestId('guest-wall')).toHaveCount(0);
  await step.getByRole('button', { name: 'This is my knight' }).click();
  // The face is saved on the guest's profile (it moves to the account with the rest).
  const saved = await rpc.waitFor('profile.update', (a) => 'avatar' in (a.patch ?? {}));
  expect(saved.args.patch.avatar).toBeTruthy();

  const wall = page.getByTestId('guest-wall');
  await expect(wall.getByRole('heading', { name: 'Save your knight' })).toBeVisible();
  await expect(page.getByTestId('guest-wall-found')).toContainText('Sign up to keep it, your 5 positions and 40 gold.');
  await expect(step).toHaveCount(0);
});

test('knight arm: "Later" goes straight to the wall, which names the positions and gold', async ({ page }) => {
  const rpc = await setup(page, [], positions.length, { knight: 'knight', gold: 40 });
  await startAsGuest(page);
  await solveFive(page, () => page.keyboard.press('Space'));
  await page.getByTestId('guest-knight').getByRole('button', { name: 'Later' }).click();
  const wall = page.getByTestId('guest-wall');
  await expect(wall.getByRole('heading', { name: 'Save your 5 positions' })).toBeVisible();
  await expect(page.getByTestId('guest-wall-found')).toContainText('Sign up to keep them and the 40 gold you earned.');
  expect(rpc.callsTo('profile.update').filter((c) => 'avatar' in (c.args.patch ?? {}))).toHaveLength(0);
});

test('a guest drills blunders only: opening drills wait for an account', async ({ page }) => {
  // An opening drill due first (and with the biggest swing) never shows up.
  await setup(page, [
    {
      ...positions[0],
      id: 'op1',
      kind: 'opening',
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      side_to_move: 'black',
      played_move: 'g8h6',
      correct_moves: [{ move: 'e7e5', eval: 0 }],
      eval_swing: 99,
      solution_line: null,
      drill_data: { source: 'book', openingFamily: "King's Pawn Game" },
    },
  ], 2);
  await startAsGuest(page);
  for (let i = 0; i < 2; i++) {
    await expect(page.getByTestId('guest-progress')).toHaveText(`${i}/5`, { timeout: 15_000 });
    await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 }); // gxh5
    await expect(page.getByTestId('drill-solved').first()).toBeVisible();
    await page.keyboard.press('Space');
  }
  // The two blunders are done and nothing else is offered: the wall, never the opening.
  await expect(page.getByTestId('guest-wall')).toBeVisible();
  await expect(page.getByTestId('opening-drill-name')).toHaveCount(0);
});

test('a guest only sees training: other app pages send it back', async ({ page }) => {
  await setup(page);
  await startAsGuest(page);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/training/);
  await expect(page.getByTestId('guest-app-shell')).toBeVisible();
});

test('"Save progress" opens the wall early and it can be closed', async ({ page }) => {
  await setup(page);
  await startAsGuest(page);
  await page.getByTestId('guest-save').click();
  await expect(page.getByTestId('guest-wall')).toBeVisible();
  await page.getByTestId('guest-wall-close').click();
  await expect(page.getByTestId('guest-wall')).toHaveCount(0);
});

test('after "Use email" sends the link, the wall shows only Check your inbox', async ({ page }) => {
  await setup(page);
  await page.route('**/api/auth/sign-up/email', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: null, user: { id: 'u1', email: 'ada@example.com' } }) }),
  );
  await startAsGuest(page);
  await page.getByTestId('guest-save').click();
  const wall = page.getByTestId('guest-wall');
  await wall.getByTestId('guest-wall-email').click();
  await wall.getByTestId('email-auth-email').fill('ada@example.com');
  await wall.getByTestId('email-auth-password').fill('correct-horse-1');
  await wall.getByTestId('email-auth-submit').click();
  await expect(wall.getByTestId('email-auth-sent')).toContainText('ada@example.com');
  await expect(wall.getByText('Check your inbox')).toBeVisible();
  await expect(wall.getByTestId('guest-wall-google')).toHaveCount(0);
  await expect(wall.getByTestId('guest-wall-lichess')).toHaveCount(0);
  await expect(wall.getByTestId('guest-wall-found')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: false });

  test('prompt, board and result fit one screen; the wall is a bottom sheet', async ({ page }) => {
    await setup(page);
    await startAsGuest(page);
    await expect(page.getByTestId('drill-prompt')).toHaveText(/White to play/);
    // One screen: the board, the prompt and the button that goes on, nothing to scroll to.
    const fits = async () => {
      const board = (await page.locator('cg-board').boundingBox())!;
      expect(board.y + board.height).toBeLessThanOrEqual(844);
      expect(await page.evaluate(() => { const m = document.querySelector('main')!; return m.scrollHeight - m.clientHeight; })).toBeLessThanOrEqual(0);
    };
    await fits();
    await solveFive(page, async () => {
      await fits();
      await page.getByTestId('drill-next').click();
    });
    const sheet = page.getByTestId('guest-wall');
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('guest-wall-google')).toBeInViewport();
  });
});

test('the onboarding questions: time controls start the import, answers are saved, the plan follows the picks', async ({ page }) => {
  const rpc = await setup(page);
  await page.goto('/');
  await page.locator('#demo-username').fill('magnus');
  await page.getByTestId('guest-start').click();
  await expect(page).toHaveURL(/\/start/, { timeout: 15_000 });

  // Time controls: unskippable, the guest starts with the picks.
  await expect(page.getByTestId('onb-tc-skip')).toHaveCount(0);
  await page.getByTestId('onb-tc-blitz').click();
  await expect(page.getByTestId('onb-tc-next')).toBeDisabled();
  await page.getByTestId('onb-tc-rapid').click();
  await page.getByTestId('onb-tc-next').click();
  const patch = (await rpc.waitFor('profile.update', (a) => 'lichess_username' in (a.patch ?? {}))).args.patch;
  expect(patch).toMatchObject({ lichess_username: 'magnus', preferred_rated_only: true, preferred_time_controls: ['rapid'] });

  // Target: rapid, 1840 now; Lichess's percentile gives the "Top N%" line.
  await expect(page.getByRole('heading', { name: 'Where do you want your rapid rating?' })).toBeVisible();
  await expect(page.getByTestId('onb-target-value')).toHaveText('1940');
  await expect(page.getByTestId('onb-target-top')).toContainText('Lichess rapid players');
  // No loading bar over the questions: it belongs to the plan's button.
  await expect(page.getByTestId('onb-build')).toHaveCount(0);
  await page.getByTestId('onb-target-next').click();

  // Minutes: 20 is Prodigy.
  await page.getByTestId('onb-minutes-slider').fill('3');
  await expect(page.getByTestId('onb-minutes-level')).toHaveText('Prodigy');
  // The top free plan names the price of more.
  await expect(page.getByTestId('onb-minutes-unlimited')).toHaveText('Want more than 20 a day? Barons train with no daily limit, from $5/month.');
  // Only the question: the plan comes on its own screen.
  await expect(page.getByText('20 blunders')).toHaveCount(0);
  await page.getByTestId('onb-minutes-next').click();

  // Focus: up to three; Endgames before Openings puts Endgames first.
  for (const f of ['endgames', 'openings', 'tactics']) await page.getByTestId(`onb-focus-${f}`).click();
  await expect(page.getByTestId('onb-focus-defending')).toBeDisabled();
  await page.getByTestId('onb-focus-next').click();

  const goals = (await rpc.waitFor('profile.update', (a) => 'commitment_level' in (a.patch ?? {}))).args.patch;
  expect(goals).toMatchObject({ commitment_level: 'obsessed', daily_positions_goal: 20, daily_games_goal: 2 });
  const answers = (await rpc.waitFor('profile.update', (a) => 'onboarding_answers' in (a.patch ?? {}))).args.patch;
  expect(answers.onboarding_answers).toEqual({
    v: 1,
    target: { tc: 'rapid', rating: 1940, from: 1840 },
    focus: ['endgames', 'openings', 'tactics'],
  });

  await expect(page.getByRole('heading', { name: 'Your plan to 1940' })).toBeVisible();
  const steps = page.getByTestId('onb-plan-steps').locator('li');
  await expect(steps).toHaveCount(4);
  // The goals they picked, in the order they picked them.
  await expect(steps.nth(0)).toContainText('Endgames');
  await expect(steps.nth(1)).toContainText('5 opening reviews');
  await expect(steps.nth(2)).toContainText('20 blunders');

  // The first drill opens with its four tips; the game move stays hidden.
  await page.getByTestId('onb-plan-start').click();
  await expect(page).toHaveURL(/\/training/, { timeout: 15_000 });
  const tip = page.getByTestId('drill-walkthrough-text');
  await expect(tip).toHaveText('This position is from your game against x.', { timeout: 15_000 });
  await page.getByTestId('drill-walkthrough-next').click();
  await expect(tip).toHaveText('Find a better move for White.');
  await page.getByTestId('drill-walkthrough-next').click();
  await expect(tip).toContainText('You get three tries.');
  await page.getByTestId('drill-walkthrough-next').click();
  await expect(tip).toContainText('These boxes track mastery.');
  await page.getByTestId('drill-walkthrough-next').click();
  await expect(page.getByTestId('drill-walkthrough')).toHaveCount(0);
  await expect(page.locator('cg-container svg.cg-shapes line')).toHaveCount(0);
});

test('a reload on the landing page goes back to the questions', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await page.locator('#demo-username').fill('magnus');
  await page.getByTestId('guest-start').click();
  await page.getByTestId('onb-tc-next').click();
  await expect(page.getByTestId('onb-target-next')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/start/);
  await expect(page.getByTestId('onb-target-next')).toBeVisible();
});

test('after signing up from the wall: straight back into the plan with a "Saved" note, no picker', async ({ page }) => {
  const today = new Date().toLocaleDateString('en-CA');
  await page.addInitScript(() => localStorage.setItem('pc:plan-resume', String(Date.now())));
  await stubApp(page, {
    user: { ...E2E_USER, id: 'e2e-new' },
    profile: {
      id: 'e2e-new',
      lichess_username: 'magnus',
      created_at: new Date().toISOString(),
      autoplay_refutation: false,
      show_answer_on_miss: false,
      commitment_level: 'regular',
      daily_positions_goal: 10,
      daily_games_goal: 1,
      last_synced_lichess_at: PAST,
    },
    games: [{ ...GAME, user_id: 'e2e-new' }],
    blunders: positions.map((p) => ({ ...p })),
    sessions: [{ id: 's0', user_id: 'e2e-new', local_date: today, blunders_attempted: 5, blunders_correct: 4, started_at: PAST }],
  });
  await page.goto('/training');
  await expect(page.getByTestId('resumed-toast')).toHaveText("Saved. 5 of 10 blunders done today. Here's the next one.", {
    timeout: 15_000,
  });
  await expect(page.locator('cg-board')).toBeVisible();
  await expect(page.getByTestId('focus-openings')).toHaveCount(0);
  // Read once: a reload is a normal visit.
  expect(await page.evaluate(() => localStorage.getItem('pc:plan-resume'))).toBeNull();
});

test('an import that finds nothing says so and can check every game (never an empty board)', async ({ page }) => {
  await setup(page, [], 0);
  const asked: URL[] = [];
  page.on('request', (r) => {
    if (r.url().includes('lichess.org/api/games/user/')) asked.push(new URL(r.url()));
  });
  // The ratings lookup fails (Lichess busy): the tiles never claim "No games yet".
  await page.route('https://lichess.org/api/user/magnus', (route) => route.fulfill({ status: 429, body: '' }));
  await page.goto('/');
  await page.locator('#demo-username').fill('magnus');
  await page.getByTestId('guest-start').click();
  await expect(page.getByTestId('onb-tc-rapid')).toContainText('–', { timeout: 15_000 });
  await expect(page.getByTestId('onb-tc-options')).not.toContainText('No games yet');
  await page.getByTestId('onb-tc-rapid').click();
  await page.getByTestId('onb-tc-next').click();
  await page.getByTestId('onb-minutes-next').click();
  await page.getByTestId('onb-focus-next').click();
  await page.getByTestId('onb-plan-start').click({ timeout: 15_000 });
  await expect(page.getByTestId('first-import-empty')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('first-import-empty')).toContainText('magnus has no rated games in the time controls you picked.');
  await expect(page.locator('cg-board')).toHaveCount(0);
  const before = asked.length;
  await page.getByTestId('first-import-all').click();
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  expect(asked.at(-1)!.searchParams.has('perfType')).toBe(false);
  await expect(page.getByTestId('first-import-empty')).toBeVisible({ timeout: 15_000 });
});
