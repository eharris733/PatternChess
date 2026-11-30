import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

/**
 * Drill feedback defaults by rating (src/lib/feedbackDefaults.ts): once the
 * onboarding import has games, the player's rating in their most-played time
 * control sets autoplay, show-answer and the extra info together, once, and
 * the import screen says so beside one switch.
 */

const USER = { id: 'feedback-user', email: 'feedback@example.com', name: 'Feedback' };
const PROFILE = {
  id: USER.id,
  display_name: 'Feedback',
  lichess_username: null,
  chesscom_username: 'feedback-test',
  preferred_rated_only: false,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  created_at: new Date().toISOString(),
  autoplay_refutation: true,
  show_answer_on_miss: false,
  reveal_before_solve: false,
};

/** One empty chess.com archive, so the import finishes at once. */
async function stubChessCom(page: Page) {
  await page.addInitScript(() => {
    const archive = 'https://api.chess.com/pub/player/feedback-test/games/2026/11';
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

const statRow = (i: number, time_control: string, user_rating: number) => ({
  id: `g${i}`,
  opening_family: null,
  opening_name: null,
  eco: null,
  user_color: 'white',
  result: 'win',
  platform: 'chesscom',
  time_control,
  clock_per_ply: null,
  rated: true,
  user_rating,
});

async function setup(page: Page, rows: ReturnType<typeof statRow>[]) {
  await stubChessCom(page);
  return stubApp(page, {
    user: USER,
    profile: PROFILE,
    gameCount: 0,
    rpc: { 'stats.gameRows': (args) => (args.afterId ? [] : rows) },
  });
}

test('under 1500: every help turns on after the import, with a line saying so', async ({ page }) => {
  const rpc = await setup(page, [statRow(1, '600', 1180), statRow(2, '600', 1240), statRow(3, '180', 1600)]);
  await page.goto('/dashboard');
  const card = page.getByTestId('onboarding-feedback-help');
  await expect(card).toContainText('Under 1500: after a miss we replay the refutation and show the answer.', {
    timeout: 15_000,
  });
  await expect(card.getByRole('checkbox')).toBeChecked();
  const patch = (await rpc.waitFor('profile.update', (a) => 'show_answer_on_miss' in (a.patch ?? {}))).args.patch;
  expect(patch).toEqual({ autoplay_refutation: true, show_answer_on_miss: true, reveal_before_solve: true });
});

test('1500 and up: the helps go off, and the switch turns them back on', async ({ page }) => {
  const rpc = await setup(page, [statRow(1, '180', 1720), statRow(2, '180', 1680)]);
  await page.goto('/dashboard');
  const card = page.getByTestId('onboarding-feedback-help');
  await expect(card).toContainText('1500 and up: after a miss you try again on your own', { timeout: 15_000 });
  await expect(card.getByRole('checkbox')).not.toBeChecked();
  await card.getByRole('checkbox').check();
  await expect(card).toContainText('After a miss we replay the refutation and show the answer.');
  await expect
    .poll(() => rpc.callsTo('profile.update').map((c) => c.args.patch).filter((p) => 'show_answer_on_miss' in p))
    .toEqual([
      { autoplay_refutation: false, show_answer_on_miss: false, reveal_before_solve: false },
      { autoplay_refutation: true, show_answer_on_miss: true, reveal_before_solve: true },
    ]);
});
