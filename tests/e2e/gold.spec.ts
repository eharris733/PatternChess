import { expect, test, type Page } from '@playwright/test';
import { stubApp, type RpcHandlers } from './helpers/api';

// Gold (src/lib/gold.ts) and knight ranks (src/lib/ranks.ts): a solve pays a
// coin that flies into the chip, the session ends with a tally, a Baron earns
// double with a coin shower, a new rank gets a banner, and Barons get the gold
// row and frame on leaderboards.

const PAST = new Date(Date.now() - 86_400_000).toISOString();

const PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  lichess_username: 'tester',
  chesscom_username: null,
  preferred_rated_only: false,
  preferred_time_controls: [],
  created_at: '2026-01-01T00:00:00.000Z',
  current_streak_days: 0,
  longest_streak_days: 0,
  last_drill_local_date: null,
  timezone: null,
  autoplay_refutation: false,
  show_answer_on_miss: false,
  commitment_level: 'regular',
  daily_positions_goal: 10,
  daily_games_goal: 1,
};

// White to play with the black queen en prise: gxh5 is the only good move.
const TACTIC = {
  id: 't1',
  game_id: 'g1',
  kind: 'tactic',
  fen: '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1',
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
};

const GAME = { id: 'g1', platform: 'lichess', username: 'tester', opponent: 'rival', pgn: '1. e4 *', played_at: PAST, user_color: 'white', result: 'loss', analyzed_at: PAST };

const BARON = { status: 'active', current_period_end: null, cancel_at_period_end: false, first_supported_at: PAST };

/** gold.multiplier: no gear, no streak yet, no combo (each test overrides what it needs). */
const MULT = {
  baron: false,
  perks: { positions: 0, endgames: 0, openings: 0, mastery: 0, all: 0, rent: 0, jumps: 0 },
  gear: 0,
  streak: { days: 0, counted: 0, bonus: 0 },
  combo: { count: 0, bonus: 0 },
};

const breakdown = (base: number, p: Partial<Record<'gear' | 'streak' | 'combo' | 'baron', number>> = {}) => {
  const b = { base, gear: 0, streak: 0, combo: 0, baron: 0, ...p };
  return { ...b, total: b.base + b.gear + b.streak + b.combo + b.baron };
};

async function stub(page: Page, opts: { baron?: boolean; rpc?: RpcHandlers } = {}) {
  let balance = 100;
  const rec = await stubApp(page, {
    profile: PROFILE,
    blunders: [{ ...TACTIC }],
    games: [GAME],
    rpc: {
      'supporters.mine': () => (opts.baron ? BARON : null),
      // The server pays the solve inside the SR write; the balance follows.
      'blunders.updateAfterDrill': () => {
        const b = breakdown(5, opts.baron ? { baron: 5 } : {});
        balance += b.total;
        return { gold: { earned: b.total, reason: 'position', breakdown: b, combo: 1 } };
      },
      'gold.multiplier': () => ({ ...MULT, baron: !!opts.baron }),
      'gold.state': () => ({ balance, rank: 1, paid: [] }),
      'sessions.create': (a) => ({
        id: 's1',
        user_id: 'e2e-user',
        started_at: new Date().toISOString(),
        ended_at: null,
        local_date: a.localDate,
        blunders_attempted: 0,
        blunders_correct: 0,
        cycles_completed: 0,
      }),
      ...opts.rpc,
    },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
    // A player who has seen their rank already (no rank-up banner here).
    if (!localStorage.getItem('pc:rank-seen:e2e-user')) localStorage.setItem('pc:rank-seen:e2e-user', '1');
  });
  return rec;
}

async function solve(page: Page) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const at = (file: number, rank: number) => ({ x: box.x + sq * file + sq / 2, y: box.y + sq * (8 - rank) + sq / 2 });
  const from = at(6, 4);
  const to = at(7, 5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

const chip = (page: Page) => page.locator('[data-gold-chip]:visible').getByTestId('gold-balance');

test('a first-try solve pays a coin into the chip and the session ends with a tally', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/training');
  await expect(chip(page)).toHaveText('100');
  await expect(page.getByText('White to play')).toBeVisible();
  await solve(page);
  await expect(page.getByTestId('drill-solved')).toBeVisible();
  await expect(page.getByTestId('gold-pop').first()).toBeAttached();
  await expect(chip(page)).toHaveText('105');
  const write = await rec.waitFor('blunders.updateAfterDrill', (a) => a.id === 't1');
  expect(write.args.solved).toBe(true);

  await page.keyboard.press('Space');
  const tally = page.getByTestId('gold-tally');
  await expect(tally).toBeVisible();
  await expect(tally.getByTestId('gold-tally-position')).toHaveText('1 position5');
  await expect(tally.getByTestId('gold-tally-total')).toHaveText('5');
  await expect(tally.getByTestId('gold-tally-pitch')).toHaveText('Barons earn double: this session pays 10', { useInnerText: true });
  // The pitch opens the Baron sheet.
  await tally.getByTestId('gold-tally-pitch').click();
  await expect(page.getByTestId('supporter-unlock-item')).toHaveText('Double gold on every coin');
});

test('the flame chip shows what all gold is worth, the panel scopes each part, and the combo shows on the coin', async ({ page }) => {
  await stub(page, {
    rpc: {
      // Gear +18% on positions and +5% on everything, a 7-day streak (+35%), 2 in a row so far.
      'gold.multiplier': () => ({
        ...MULT,
        perks: { ...MULT.perks, positions: 18, all: 5 },
        gear: 0.23,
        streak: { days: 7, counted: 7, bonus: 0.35 },
        combo: { count: 2, bonus: 0 },
      }),
      // The third solve in a row: +20% combo. 5 → 9 (gear 1, streak 2, combo 1).
      'blunders.updateAfterDrill': () => ({ gold: { earned: 9, reason: 'position', breakdown: breakdown(5, { gear: 1, streak: 2, combo: 1 }), combo: 3 } }),
    },
  });
  await page.goto('/training');
  const chipBtn = page.locator('[data-testid="gold-multiplier-chip"]:visible');
  // On all you earn: 1 + 5% gear + 35% streak.
  await expect(chipBtn.getByTestId('gold-multiplier-value')).toHaveText('×1.4');
  await chipBtn.click();
  const panel = page.getByTestId('gold-multiplier-panel');
  await expect(panel.getByTestId('gold-multiplier-title')).toHaveText('×1.4 on all you earn');
  await expect(panel.getByTestId('gold-mult-items-value')).toHaveText('+5%');
  await expect(panel.getByTestId('gold-mult-perks')).toHaveText('+5% all gold+18% positions');
  await expect(panel.getByTestId('gold-mult-items-link')).toHaveAttribute('href', '/journey?tab=armory');
  await expect(panel.getByTestId('gold-mult-streak')).toContainText('Streak, 7 days');
  await expect(panel.getByTestId('gold-mult-streak-value')).toHaveText('+35%');
  await expect(panel.getByTestId('gold-mult-streak')).toContainText('+5% each day you train, up to +50%');
  await expect(panel.getByTestId('gold-mult-streak-next')).toHaveText('Train tomorrow: +40%');
  await expect(panel.getByTestId('gold-mult-streak-pips')).toHaveAttribute('data-filled', '7');
  await expect(panel.getByTestId('gold-mult-combo')).toContainText('Combo, while you train');
  await expect(panel.getByTestId('gold-mult-combo-value')).toHaveText('+0%');
  await expect(panel.getByTestId('gold-mult-combo')).toContainText('Solve 3 / 5 / 10 in a row on the first try');
  await expect(panel.getByTestId('gold-mult-combo-next')).toHaveText('1 more for +20% on solves');
  await expect(panel.getByTestId('gold-mult-combo-pips')).toHaveAttribute('data-filled', '2');
  await expect(panel.getByTestId('gold-mult-baron-line')).toHaveText('Barons double it: ×2.8');
  // No ledger maths and no cap line any more.
  await expect(panel).not.toContainText('capped');
  await expect(panel).not.toContainText('Total');
  // The Baron button opens the Baron sheet.
  await panel.getByTestId('gold-mult-baron-cta').click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('supporter-unlock')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('supporter-unlock')).toHaveCount(0);

  await expect(page.getByText('White to play')).toBeVisible();
  await solve(page);
  await expect(page.getByTestId('drill-solved')).toBeVisible();
  // The coin says what the combo did on this solve; the chip keeps the all-gold number.
  await expect(page.getByTestId('gold-pop').first()).toContainText('+9');
  await expect(page.getByTestId('gold-pop').first()).toContainText('combo ×1.2');
  await expect(chipBtn.getByTestId('gold-multiplier-value')).toHaveText('×1.4');
  await expect(chip(page)).toHaveText('109');

  await page.keyboard.press('Space');
  const tally = page.getByTestId('gold-tally');
  await expect(tally.getByTestId('gold-tally-position')).toHaveText('1 position5');
  await expect(tally.getByTestId('gold-tally-gear')).toHaveText('Gear bonus1');
  await expect(tally.getByTestId('gold-tally-streak')).toHaveText('Streak +35%2');
  await expect(tally.getByTestId('gold-tally-combo')).toHaveText('Combo on solves1');
  await expect(tally.getByTestId('gold-tally-total')).toHaveText('9');
  await expect(tally.getByTestId('gold-tally-pitch')).toHaveText('Barons earn double: this session pays 18', { useInnerText: true });
});

test('a Baron earns double and gets the coin shower', async ({ page }) => {
  await stub(page, { baron: true });
  await page.goto('/training');
  await expect(page.getByText('White to play')).toBeVisible();
  await solve(page);
  await expect(page.locator('[data-shower]').first()).toBeAttached();
  await expect(chip(page)).toHaveText('110');
  await page.keyboard.press('Space');
  const tally = page.getByTestId('gold-tally');
  await expect(tally.getByTestId('gold-tally-total')).toHaveText('10');
  await expect(tally.getByTestId('gold-tally-baron')).toHaveText('Baron double5');
  await expect(tally.getByTestId('gold-tally-pitch')).toHaveCount(0);
});

test('reaching a new rank shows the banner once, with its purse', async ({ page }) => {
  await stub(page, {
    rpc: { 'profile.trainingTotals': () => ({ minutes: 0, activeDays: 2, positions: 30 }) },
  });
  await page.goto('/dashboard');
  const banner = page.getByTestId('rank-up');
  await expect(banner).toBeVisible();
  await expect(banner.getByTestId('rank-up-name')).toHaveText('Page');
  await expect(banner).toContainText('+200');
  await expect(banner).toContainText('Next: Squire');
  await banner.getByRole('button', { name: 'Onward' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('nav-gold').first()).toBeAttached();
  await expect(page.getByTestId('rank-up')).toHaveCount(0);
});

test('a new Renown star past the top rank shows the Renown banner with its purse', async ({ page }) => {
  // Seen: the top rank and one star (12 + 1). 17,500 positions = ★2.
  await page.addInitScript(() => localStorage.setItem('pc:rank-seen:e2e-user', '13'));
  await stub(page, {
    rpc: { 'profile.trainingTotals': () => ({ minutes: 0, activeDays: 400, positions: 17_500 }) },
  });
  await page.goto('/dashboard');
  const banner = page.getByTestId('rank-up');
  await expect(banner).toHaveAttribute('data-kind', 'renown');
  await expect(banner.getByTestId('rank-up-name')).toHaveText('Renown ★2');
  await expect(banner).toContainText('+1,500');
  await expect(banner).toContainText('1,500 positions to ★3');
  await banner.getByRole('button', { name: 'Onward' }).click();
  await expect(page.getByTestId('nav-rank').first()).toHaveText('Blade of the Board ★2');
});

test('Barons get the gold row and frame on leaderboards, and every row shows its knight rank', async ({ page }) => {
  await stub(page, {
    rpc: {
      'leaderboard.get': () => ({
        since: null,
        rows: [
          { rank: 1, label: 'lordly', value: 900, isMe: false, flair: null, supporter: 'supporter', title: null, avatar: null, knightRank: 8 },
          { rank: 2, label: 'plain', value: 400, isMe: false, flair: null, supporter: null, title: null, avatar: null, knightRank: 3 },
        ],
        me: null,
      }),
    },
  });
  await page.goto('/leaderboards');
  // Richest is the first tab and opens by default, its values with a coin.
  const tabs = page.getByRole('tablist', { name: 'Leaderboard metric' }).getByRole('tab');
  await expect(tabs.first()).toHaveText('Richest');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  // It opens on this week (audit 3.15), where a newcomer can place.
  await expect(page.getByTestId('leaderboard-gold-caption')).toHaveText('Gold earned by playing this week. Spending it never lowers your place.');
  await expect(page.getByTestId('leaderboard-value').first().locator('svg')).toHaveCount(1);
  await page.getByRole('tab', { name: 'All-time' }).click();
  await expect(page.getByTestId('leaderboard-gold-caption')).toHaveText('Gold earned, all time. Spending it never lowers your place.');
  const rows = page.locator('li', { has: page.getByTestId('leaderboard-knight-rank') });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-baron', 'true');
  await expect(rows.nth(0).getByTestId('leaderboard-knight-rank')).toHaveText('Captain');
  await expect(rows.nth(1)).not.toHaveAttribute('data-baron', 'true');
  await expect(rows.nth(1).getByTestId('leaderboard-knight-rank')).toHaveText('Squire');
});
