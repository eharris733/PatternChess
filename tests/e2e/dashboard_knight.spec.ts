import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';
import { KNIGHT_BLUNDERS, KNIGHT_PROFILE, knightWorld } from './helpers/knightWorld';
import { mapById } from '../../src/lib/journey';
import { achievementGold } from '../../src/lib/achievements';

// The knight's dashboard (B2) and achievements you collect (B1): the knight
// card, the "waiting for you" boxes (achievements, rent, a jump, new gear),
// the trophy case, the Collect step (nothing pays until it is pressed), the
// sidebar's count, the ready toast on other pages and the first-visit tour.
// The server's collect rules are tested in functions/_shared/rpc/cosmetics.test.ts.

const HAMLET = mapById('hamlet')!;

async function open(page: Page, world: ReturnType<typeof knightWorld>, extra: { dashboardTour?: boolean; seenItems?: string[] } = {}) {
  if (extra.seenItems) {
    await page.addInitScript((ids: string[]) => {
      if (!localStorage.getItem('pc:armory-seen:e2e-user')) localStorage.setItem('pc:armory-seen:e2e-user', JSON.stringify(ids));
    }, extra.seenItems);
  }
  const rec = await stubApp(page, {
    profile: KNIGHT_PROFILE,
    blunders: KNIGHT_BLUNDERS,
    rpc: world.handlers,
    dashboardTour: extra.dashboardTour,
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('knight-hero')).toBeVisible();
  return rec;
}

test('the dashboard opens on the knight: rank, gold and the way into the journey and armory', async ({ page }) => {
  const world = knightWorld();
  await open(page, world);
  const hero = page.getByTestId('knight-hero');
  await expect(hero.getByTestId('dash-greeting')).toHaveText('Day 4, E2E. Keep it going.');
  await expect(hero.getByTestId('knight-hero-rank-name')).not.toBeEmpty();
  await expect(hero.getByTestId('knight-hero-next')).toContainText(/positions? to|day/);
  await expect(hero.getByTestId('knight-hero-gold')).toContainText('180');
  // The workout sits beside it, with its Start button.
  await expect(page.getByTestId('daily-plan')).toBeVisible();
  await expect(page.getByTestId('plan-start')).toBeVisible();
  await hero.getByTestId('knight-hero-armory').click();
  await expect(page).toHaveURL(/\/journey\?tab=armory$/);
});

test('waiting boxes: rent before the first position, a jump in reach, new gear; each with one button', async ({ page }) => {
  const world = knightWorld({ ready: [], newItem: true });
  await open(page, world, { seenItems: ['kettle-hat', 'patched-tunic', 'iron-mace'] });
  await expect(page.getByTestId('plan-rent')).toHaveText('Your Mill has 30 gold waiting. Train a position to collect it.');
  await expect(page.getByTestId('notice-jump')).toContainText('You can jump now');
  await expect(page.getByTestId('notice-armory')).toContainText('New in your armory: Wooden Buckler');
  await expect(page.getByTestId('notice-achievements')).toHaveCount(0);
  await page.getByTestId('notice-armory-go').click();
  await expect(page).toHaveURL(/\/journey\?tab=armory$/);
  // Opening the armory saw it: the box is gone.
  await page.goto('/dashboard');
  await expect(page.getByTestId('knight-hero')).toBeVisible();
  await expect(page.getByTestId('notice-jump')).toBeVisible();
  await expect(page.getByTestId('notice-armory')).toHaveCount(0);
});

test('gear owned before the first visit is never "new"', async ({ page }) => {
  await open(page, knightWorld({ ready: [], newItem: true }));
  await expect(page.getByTestId('notice-jump')).toBeVisible();
  await expect(page.getByTestId('notice-armory')).toHaveCount(0);
});

test('earned achievements wait for Collect: the sidebar and the trophy case count them, Collect pays once', async ({ page }) => {
  const world = knightWorld();
  const rec = await open(page, world);
  const gold = achievementGold('review-1') + achievementGold('connect-lichess');
  await expect(page.getByTestId('nav-achievements-badge')).toHaveText('2');
  await expect(page.getByTestId('trophy-case-count')).toHaveText('2');
  await expect(page.getByTestId('trophy-review-1')).toHaveAttribute('data-kind', 'ready');
  await expect(page.getByTestId('trophy-streak-3')).toHaveAttribute('data-kind', 'won');
  await expect(page.getByTestId('notice-achievements')).toContainText('2 achievements ready to collect');
  // Nothing was paid on the way in, and the ready toast stays off the dashboard.
  expect(rec.callsTo('achievements.collect')).toHaveLength(0);
  await expect(page.getByTestId('achievement-ready-toast')).toHaveCount(0);

  await page.getByTestId('notice-achievements-go').click();
  await expect.poll(() => rec.callsTo('achievements.collect').map((c) => (c.args.ids as string[]).sort())).toEqual([['connect-lichess', 'review-1']]);
  await expect(page.getByTestId('achievement-gold-toast')).toContainText(`+${gold} gold`);
  await expect(page.getByTestId('notice-achievements')).toHaveCount(0);
  await expect(page.getByTestId('nav-achievements-badge')).toHaveCount(0);
  await expect(page.getByTestId('trophy-review-1')).toHaveAttribute('data-kind', 'won');
});

test('one trophy collects on its own', async ({ page }) => {
  const world = knightWorld();
  const rec = await open(page, world);
  await page.getByTestId('trophy-collect-review-1').click();
  await expect.poll(() => rec.callsTo('achievements.collect').map((c) => c.args.ids)).toEqual([['review-1']]);
  await expect(page.getByTestId('trophy-case-count')).toHaveText('1');
  await expect(page.getByTestId('achievement-gold-toast-name')).toHaveText('First Drill');
});

test('/achievements marks ready tiles and collects from the tile or all at once', async ({ page }) => {
  const world = knightWorld();
  const rec = await stubApp(page, { profile: KNIGHT_PROFILE, blunders: KNIGHT_BLUNDERS, rpc: world.handlers });
  await page.goto('/achievements');
  await expect(page.getByTestId('achievement-review-1')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('achievement-ready-review-1')).toHaveText('Ready to collect');
  await page.getByTestId('achievement-collect-connect-lichess').click();
  await expect.poll(() => rec.callsTo('achievements.collect').map((c) => c.args.ids)).toEqual([['connect-lichess']]);
  await expect(page.getByTestId('achievement-connect-lichess')).not.toHaveAttribute('data-ready', 'true');
  await page.getByTestId('achievements-collect-all').click();
  await expect.poll(() => rec.callsTo('achievements.collect').length).toBe(2);
  await expect(page.getByTestId('achievements-ready-bar')).toHaveCount(0);
  // The profile's trophy badge counts what is left to collect: nothing.
  await page.goto('/profile');
  await expect(page.getByTestId('achievements-link')).toBeVisible();
  await expect(page.getByTestId('achievements-unseen')).toHaveCount(0);
});

test('on another page a new achievement is announced once, with Collect', async ({ page }) => {
  const world = knightWorld({ ready: ['review-1'] });
  const rec = await stubApp(page, { profile: KNIGHT_PROFILE, blunders: KNIGHT_BLUNDERS, rpc: world.handlers });
  await page.goto('/vault');
  const toast = page.getByTestId('achievement-ready-toast');
  await expect(toast).toContainText('Achievement ready to collect');
  await expect(page.getByTestId('achievement-ready-toast-name')).toHaveText('First Drill');
  await page.getByTestId('achievement-ready-collect').click();
  await expect.poll(() => rec.callsTo('achievements.collect').map((c) => c.args.ids)).toEqual([['review-1']]);
  await expect(page.getByTestId('achievement-gold-toast')).toContainText(`+${achievementGold('review-1')} gold`);
});

test('the first-visit tour: knight, workout, explore; Skip ends it for good', async ({ page }) => {
  await open(page, knightWorld(), { dashboardTour: true });
  const tour = page.getByTestId('dash-tour');
  await expect(tour).toHaveAttribute('data-step', '1');
  await expect(tour).toContainText('This is your knight');
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveAttribute('data-step', '2');
  await expect(tour).toContainText("Today's workout");
  await page.getByTestId('tour-skip').click();
  await expect(tour).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('knight-hero')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByTestId('dash-tour')).toHaveCount(0);
});

test('the tour runs to the end with Next', async ({ page }) => {
  await open(page, knightWorld(), { dashboardTour: true });
  const tour = page.getByTestId('dash-tour');
  await page.getByTestId('tour-next').click();
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveAttribute('data-step', '3');
  await expect(tour).toContainText('More to explore');
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('pc:dash-tour:e2e-user'))).toBe('done');
});

test('HAMLET start square holds no estate (the stub relies on c3 being the Mill)', () => {
  expect(HAMLET.squares.c3.prize).toEqual({ type: 'estate', id: 'mill' });
});
