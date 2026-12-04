import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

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

async function setup(page: Page, extra: Record<string, unknown>[] = [], tactics = positions.length) {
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

async function startAsGuest(page: Page) {
  await page.goto('/');
  await page.locator('#demo-username').fill('magnus');
  await page.getByTestId('guest-start').click();
  await expect(page).toHaveURL(/\/training/, { timeout: 15_000 });
  await expect(page.getByTestId('guest-app-shell')).toBeVisible();
}

async function solveFive(page: Page, next: () => Promise<void>) {
  for (let i = 0; i < 5; i++) {
    await expect(page.getByTestId('guest-progress')).toHaveText(`${i}/5`, { timeout: 15_000 });
    await dragMove(page, { file: 6, rank: 4 }, { file: 7, rank: 5 }); // gxh5
    await expect(page.getByText('Solution correct').first()).toBeVisible();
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
  await expect(wall.getByRole('heading', { name: 'You solved 5 of 5.' })).toBeVisible();
  await expect(page.getByTestId('guest-wall-google')).toBeVisible();
  await expect(page.getByTestId('guest-wall-lichess')).toBeVisible();
  await expect(page.getByTestId('guest-wall-close')).toHaveCount(0); // no skip
  // Email sign-up right on the wall, sign-in one switch away.
  const form = page.getByTestId('email-auth-form');
  await expect(form).toHaveAttribute('data-mode', 'signup');
  await page.getByTestId('email-auth-switch').click();
  await expect(form).toHaveAttribute('data-mode', 'signin');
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
    await expect(page.getByText('Solution correct').first()).toBeVisible();
    await page.keyboard.press('Space');
  }
  // The two blunders are done and nothing else is offered: the wall, never the opening.
  await expect(page.getByTestId('guest-wall')).toBeVisible();
  await expect(page.getByText(/Play the move for/)).toHaveCount(0);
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

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: false });

  test('prompt, board and result fit one screen; the wall is a bottom sheet', async ({ page }) => {
    await setup(page);
    await startAsGuest(page);
    const prompt = page.getByTestId('mobile-drill-prompt');
    await expect(prompt).toHaveText(/White to play/);
    const board = await page.locator('cg-board').boundingBox();
    expect(board).not.toBeNull();
    // The prompt sits above the board and the whole board is on screen.
    expect((await prompt.boundingBox())!.y).toBeLessThan(board!.y);
    expect(board!.y + board!.height).toBeLessThanOrEqual(844);

    await solveFive(page, async () => {
      const bar = page.getByTestId('mobile-drill-result');
      await expect(bar).toBeVisible();
      const box = await bar.boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(844);
      await bar.getByRole('button').click();
    });
    const sheet = page.getByTestId('guest-wall');
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('guest-wall-google')).toBeInViewport();
  });
});
