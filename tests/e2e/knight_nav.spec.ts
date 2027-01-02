import { expect, test, type Page } from '@playwright/test';
import { stubApp, stubRpc, stubSession } from './helpers/api';

// Round 3 of the Baron feedback (2026-12-30): the sidebar's gold and knight
// open the armory (the gear opens settings), the collapsed rail fits, a new
// account makes its knight once, the armory holds the face picker, and the
// Baron page shows the player's own knight in the gold frame.

const TODAY = new Date().toISOString().slice(0, 10);
const LOOK = ['kettle-hat', 'hauberk'];
const AVATAR = { background: 'mint', skin: 's5', hair: 'afro', hairColor: 'black', eyes: 'dots', mouth: 'smile', outfit: 'tee', outfitColor: 'red', accessory: 'none', back: 'none' };

function profile(extra: Record<string, unknown> = {}) {
  return {
    id: 'e2e-user',
    display_name: 'E2E User',
    lichess_username: 'tester',
    created_at: '2026-01-01T00:00:00.000Z',
    current_streak_days: 7,
    last_drill_local_date: TODAY,
    commitment_level: 'regular',
    daily_positions_goal: 10,
    daily_games_goal: 1,
    avatar: AVATAR,
    ...extra,
  };
}

async function app(page: Page, p: Record<string, unknown> = profile()) {
  const rec = await stubApp(page, {
    profile: p,
    knightStep: true,
    games: [{ id: 'g1', platform: 'lichess', username: 'tester', opponent: 'rival', pgn: '1. e4 *', played_at: '2026-12-01T00:00:00Z', user_color: 'white', result: 'loss', analyzed_at: '2026-12-01T00:00:00Z' }],
    rpc: {
      'gold.state': () => ({ balance: 12_345, rank: 1, paid: [] }),
      'gold.multiplier': () => ({ baron: false, perks: { positions: 0, endgames: 0, openings: 0, mastery: 0, all: 0, rent: 0, jumps: 0 }, gear: 0, streak: { days: 2, counted: 2, bonus: 0.1 }, combo: { count: 0, bonus: 0 } }),
      'armory.look': () => ({ shown: LOOK }),
      'baron.offers': () => ({ founderSeatsLeft: 73, lifetimeLeft: 4 }),
      'journey.state': () => ({
        gold: 12_345,
        baron: false,
        currentMap: 'hamlet',
        maps: [
          { id: 'hamlet', open: true, at: 'c1', claimed: ['c1'] },
          { id: 'village', open: false, at: 'a1', claimed: [] },
          { id: 'city', open: false, at: 'd1', claimed: [] },
          { id: 'kingdom', open: false, at: 'e1', claimed: [] },
        ],
        items: LOOK.map((id) => ({ id, level: 1, equipped: true })),
        hammers: 0,
        introAt: '2026-12-01T00:00:00.000Z',
        hiddenSlots: [],
        firstJump: false,
        rentPerDay: 0,
        rentThrough: null,
        perks: { positions: 5, endgames: 0, openings: 0, mastery: 0, all: 0, rent: 0, jumps: 0 },
        paid: [],
      }),
    },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
    localStorage.setItem('pc:rank-seen:e2e-user', '99');
  });
  return rec;
}

test('the sidebar gold and knight open the armory, the gear opens settings, and the collapsed rail fits', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await app(page);
  await page.goto('/dashboard');
  const nav = page.getByRole('complementary');
  await expect(nav.getByTestId('nav-gold')).toHaveAttribute('href', '/journey?tab=armory');
  await expect(nav.getByTestId('nav-knight')).toHaveAttribute('href', '/journey?tab=armory');
  await expect(nav.getByTestId('settings-link')).toHaveAttribute('href', '/profile#settings');
  await expect(nav.getByTestId('gold-balance')).toHaveText('12,345');

  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  const identity = nav.getByTestId('sidebar-identity');
  await expect(nav.getByTestId('gold-balance')).toHaveText('12k');
  await expect(nav.getByTestId('gold-multiplier-value')).toHaveText('×1.1');
  await expect(nav.getByTestId('streak-rail-days')).toHaveText('7');
  // Nothing in the rail's identity block sticks out past it.
  await page.waitForTimeout(400);
  const overflow = await identity.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('*')]
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5)).length;
  });
  expect(overflow).toBe(0);
  // The gear stays reachable collapsed.
  await expect(nav.getByTestId('settings-link')).toBeVisible();
  await nav.getByTestId('nav-knight').click();
  await expect(page).toHaveURL(/\/journey\?tab=armory$/);
});

test('the phone header bust and gold open the armory', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await app(page);
  await page.goto('/dashboard');
  await expect(page.getByTestId('header-bust')).toHaveAttribute('href', '/journey?tab=armory');
  await expect(page.getByTestId('header-gold')).toHaveAttribute('href', '/journey?tab=armory');
});

test('a new account makes its knight once; Continue keeps the face shown and it never asks again', async ({ page }) => {
  const rec = await app(page, profile({ created_at: new Date().toISOString(), avatar: null }));
  await page.goto('/dashboard');
  const step = page.getByTestId('onboarding-knight');
  await expect(step).toBeVisible();
  await expect(step.getByRole('heading', { name: 'Make your knight' })).toBeVisible();
  // The key four parts only.
  await expect(step.getByRole('tab')).toHaveText(['Skin', 'Hair', 'Hair colour', 'Eyes']);
  await expect(step.getByTestId('avatar-options-skin')).not.toContainText('Demon');
  await expect(step.getByTestId('face-skip')).toHaveCount(0);
  await step.getByTestId('avatar-save').click();
  const save = await rec.waitFor('profile.update', (a) => !!(a.patch as { avatar?: unknown } | undefined)?.avatar);
  expect((save.args.patch as { avatar: { skin: string } }).avatar.skin).toMatch(/^s\d+$/);
  await expect(step).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('dashboard-insights').or(page.getByRole('heading', { level: 1 })).first()).toBeVisible();
  await expect(page.getByTestId('onboarding-knight')).toHaveCount(0);
});

test('accounts made before the knight step never see it', async ({ page }) => {
  await app(page, profile({ avatar: null }));
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByTestId('onboarding-knight')).toHaveCount(0);
});

test('Continue saves the face picked in the knight step', async ({ page }) => {
  const rec = await app(page, profile({ created_at: new Date().toISOString(), avatar: null }));
  await page.goto('/dashboard');
  const step = page.getByTestId('onboarding-knight');
  await step.getByTestId('avatar-option-skin-s2').click();
  await step.getByTestId('avatar-save').click();
  const save = await rec.waitFor('profile.update', (a) => !!(a.patch as { avatar?: unknown } | undefined)?.avatar);
  expect((save.args.patch as { avatar: { skin: string } }).avatar.skin).toBe('s2');
  await expect(step).toHaveCount(0);
});

test('the armory opens the face picker in a dialog', async ({ page }) => {
  await app(page);
  await page.goto('/journey?tab=armory');
  await page.getByTestId('armory-customize-look').click();
  const dialog = page.getByTestId('customize-look');
  await expect(dialog.getByTestId('face-picker')).toBeVisible();
  await expect(dialog.getByTestId('face-open-armory')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a locked face option opens the Baron sheet with the knight wearing it', async ({ page }) => {
  await app(page);
  await page.goto('/journey?tab=armory');
  await page.getByTestId('armory-customize-look').click();
  const dialog = page.getByTestId('customize-look');
  await dialog.getByRole('tab', { name: 'Hair', exact: true }).click();
  const mohawk = dialog.getByTestId('avatar-option-hair-mohawk');
  await expect(mohawk).toHaveAttribute('data-locked', 'true');
  await mohawk.click();
  const sheet = page.getByTestId('supporter-unlock-sheet');
  await expect(sheet.getByTestId('baron-portrait')).toHaveAttribute('data-face', 'hair:mohawk');
  // Bare-headed, so the helm doesn't hide the hair.
  await expect(sheet.getByTestId('baron-portrait')).toHaveAttribute('data-gear', 'hauberk');
  await expect(sheet.getByTestId('baron-showcase')).toContainText('You, with');
});

test("the Baron page shows the player's own knight in the gold frame, and a plain one signed out", async ({ page }) => {
  await app(page);
  await page.goto('/supporter');
  const portrait = page.getByTestId('baron-showcase').getByTestId('baron-portrait');
  await expect(portrait).toHaveAttribute('data-gear', LOOK.join(','));
  await expect(page.getByTestId('baron-showcase-row')).toContainText('tester');
  // The founder strip explains itself.
  const toggle = page.getByTestId('founder-offer-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('founder-offer-details')).toContainText('A 30-minute call with the founders');
  await expect(page.getByTestId('founder-offer-details')).toContainText('We email you within 2 days to book it');
});

test('signed out, the Baron portrait is the plain default knight', async ({ page }) => {
  await stubSession(page, null);
  await stubRpc(page, { 'baron.offers': () => ({ founderSeatsLeft: 73, lifetimeLeft: 4 }) });
  await page.goto('/supporter');
  await expect(page.getByTestId('baron-showcase').getByTestId('baron-portrait')).toHaveAttribute('data-gear', '');
});

test('the unlock sheet fits a 1280×720 window without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await app(page);
  await page.goto('/dashboard');
  await page.locator('[data-testid="gold-multiplier-chip"]:visible').first().click();
  await page.getByTestId('gold-mult-baron-cta').click();
  const sheet = page.getByTestId('supporter-unlock-sheet');
  await expect(sheet).toBeVisible();
  await page.getByTestId('founder-offer-toggle').click();
  const [scroll, client] = await sheet.evaluate((el) => [el.scrollHeight, el.clientHeight]);
  expect(scroll).toBeLessThanOrEqual(client);
});

test('the first tap on the gold says what gold is, then later taps open the armory (walkthrough F10)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await app(page);
  await page.goto('/dashboard');
  const nav = page.getByRole('complementary');
  await nav.getByTestId('nav-gold').click();
  await expect(page.getByTestId('gold-explainer')).toContainText('This is your gold');
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByTestId('gold-explainer-ok').click();
  await expect(page.getByTestId('gold-explainer')).toHaveCount(0);
  await nav.getByTestId('nav-gold').click();
  await expect(page).toHaveURL(/\/journey\?tab=armory/);
  await expect(page.getByTestId('gold-explainer')).toHaveCount(0);
});
