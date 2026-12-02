import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

/**
 * The multi-step onboarding (src/components/onboarding/OnboardingSteps.tsx):
 * the player's biggest blunder first, two one-tap questions, the daily
 * commitment, then the three biggest swings with a line checking the answer
 * against their games, and "Fix them now" drills exactly those first.
 */

const USER = { id: 'steps-user', email: 'steps@example.com', name: 'Steps' };
const PROFILE = {
  id: USER.id,
  display_name: 'Steps',
  lichess_username: null,
  chesscom_username: 'steps-test',
  preferred_rated_only: false,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  created_at: new Date().toISOString(),
};

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PAST = '2026-01-01T00:00:00.000Z';

/** A fresh tactic from the import: never attempted, due now. */
function tactic(id: string, evalSwing: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    game_id: `g-${id}`,
    kind: 'tactic',
    fen: START,
    move_number: 12,
    played_move: 'f2f3',
    correct_moves: [{ move: 'e2e4', eval: 150 }],
    eval_before: 150,
    eval_after: 250,
    eval_swing: evalSwing,
    side_to_move: 'white',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'middlegame',
    motifs: [],
    ...overrides,
  };
}

/** One empty chess.com archive, so the import finishes at once. */
async function stubChessCom(page: Page) {
  await page.addInitScript(() => {
    const archive = 'https://api.chess.com/pub/player/steps-test/games/2026/11';
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const origFetch = window.fetch.bind(window);
    window.fetch = (input: any, init?: any) => {
      const url: string = typeof input === 'string' ? input : input?.url ?? '';
      if (url.endsWith('/games/archives') && url.includes('api.chess.com')) return Promise.resolve(json({ archives: [archive] }));
      if (url === archive) return Promise.resolve(json({ games: [] }));
      return origFetch(input, init);
    };
  });
}

const BLUNDERS = [
  tactic('small', 18),
  tactic('defence', 52, { motifs: ['allowedFork', 'defensiveMistake'] }),
  tactic('free-piece', 41, { motifs: ['hangingPiece'] }),
  tactic('mid', 30),
  tactic('tried', 90, { times_attempted: 1, cycle_number: 1 }),
];

async function setup(page: Page) {
  await stubChessCom(page);
  return stubApp(page, {
    user: USER,
    profile: PROFILE,
    gameCount: 0,
    blunders: BLUNDERS,
    rpc: {
      'blunders.causeCounts': () => ({
        total: 31,
        byCause: { hangingPieces: 14, missedTactics: 6, walkedIntoTactics: 9, openings: 4, endgames: 2 },
      }),
    },
  });
}

test('biggest blunder first, questions, then the three biggest swings drilled first', async ({ page }) => {
  const rpc = await setup(page);
  await page.goto('/dashboard');

  // Step 1: the biggest first impression (a missed free piece beats a bigger defensive slip).
  await expect(page.getByTestId('onboarding-step-first')).toBeVisible({ timeout: 15_000 });
  const biggest = page.getByTestId('onboarding-biggest');
  await expect(biggest).toContainText('−41%', { timeout: 15_000 });
  await expect(biggest).toContainText('After 12. f3 it was');
  await expect(page.getByTestId('onboarding-step-count')).toHaveText('Step 1 of 5');
  await page.getByTestId('onboarding-next').click();

  // Step 2: what loses you games. One tap saves and moves on.
  await page.getByTestId('onboarding-cause').getByRole('button', { name: 'Hanging pieces' }).click();
  const saved = await rpc.waitFor('profile.update', (a) => 'onboarding_answers' in (a.patch ?? {}));
  expect(saved.args.patch.onboarding_answers).toEqual({ lossCause: 'hangingPieces', v: 1 });

  // Step 3: skippable.
  await expect(page.getByTestId('onboarding-goal')).toBeVisible();
  await page.getByTestId('onboarding-skip').click();

  // Step 4: the commitment, then the reveal.
  await expect(page.getByTestId('onboarding-step-commit')).toBeVisible();
  await page.getByTestId('onboarding-next').click();

  const reveal = page.getByTestId('onboarding-reveal');
  await expect(page.getByRole('heading', { name: 'Your 3 biggest swings' })).toBeVisible();
  await expect(reveal.locator('figure')).toHaveCount(3);
  await expect(page.getByTestId('onboarding-verdict')).toHaveText(
    'You said hanging pieces. Your games agree: 14 of your 31 blunders left a piece hanging or missed a free one.',
  );

  await page.getByTestId('onboarding-fix').click();
  await expect(page).toHaveURL(/\/training$/);
  // The three shown are drilled first, best first; an attempted row never shows.
  const leadWith = await page.evaluate(() => (history.state as { usr?: { leadWith?: string[] } })?.usr?.leadWith);
  expect(leadWith).toEqual(['free-piece', 'defence', 'mid']);
});

test('skip to my blunders once three are ready', async ({ page }) => {
  await setup(page);
  await page.goto('/dashboard');
  await expect(page.getByTestId('onboarding-biggest')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('onboarding-skip-to-blunders').click();
  await expect(page.getByTestId('onboarding-reveal').locator('figure')).toHaveCount(3);
  // No answer given: the verdict names the biggest leak instead.
  await expect(page.getByTestId('onboarding-verdict')).toHaveText(
    'Your biggest leak so far: 14 of your 31 blunders left a piece hanging or missed a free one.',
  );
});

test('an import with no games says so and searches again with wider filters (2026-12-01)', async ({ page }) => {
  await stubChessCom(page);
  const rpc = await stubApp(page, {
    user: USER,
    profile: { ...PROFILE, preferred_rated_only: true },
    gameCount: 0,
    blunders: [],
  });
  await page.goto('/dashboard');

  // Never "No blunders found yet" into an empty plan: name the account and offer the filters.
  const noGames = page.getByTestId('no-games-found');
  await expect(noGames).toBeVisible({ timeout: 15_000 });
  await expect(noGames.getByRole('heading', { name: "We didn't find any games" })).toBeVisible();
  await expect(noGames.getByTestId('no-games-sources')).toContainText('steps-test');

  // Unticking "rated only" saves the wider filter (which re-runs the import).
  await noGames.getByRole('checkbox', { name: /rated/i }).uncheck();
  await noGames.getByTestId('no-games-search-again').click();
  const saved = await rpc.waitFor('profile.update', (a) => a.patch?.preferred_rated_only === false);
  expect(saved.args.patch.preferred_rated_only).toBe(false);
});

test('with no games, "Play a bot" leaves onboarding for the bots', async ({ page }) => {
  await stubChessCom(page);
  await stubApp(page, { user: USER, profile: PROFILE, gameCount: 0, blunders: [] });
  await page.goto('/dashboard');
  await page.getByTestId('no-games-play-bot').click({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByTestId('onboarding-steps')).toHaveCount(0);

  // /training says the same thing, never "You're caught up".
  await page.evaluate(() => {
    history.pushState({}, '', '/training');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByTestId('training-no-games')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('training-empty')).toHaveCount(0);
});
