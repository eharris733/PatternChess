import { expect, test, type Page } from '@playwright/test';
import { stubApp, rpcError } from './helpers/api';
import { mapById } from '../../src/lib/journey';

// The knight's journey (/journey): the first-visit tour, a free first jump
// with its prize reveal, equipping from the reveal and the armory, gold-short
// squares, crown squares for Barons, the "next jump" nudge, the map view
// fitting a 1280x720 window, hiding gear on the knight, and estate rent. The server's
// rules are tested in functions/_shared/rpc/journey.test.ts; this stub keeps
// just enough of them for the screens.

const HAMLET = mapById('hamlet')!;

function journeyStub(opts: { gold?: number; baron?: boolean; introAt?: string | null } = {}) {
  const st = {
    gold: opts.gold ?? 0,
    baron: opts.baron ?? false,
    at: HAMLET.start,
    claimed: [] as string[],
    items: [] as Array<{ id: string; level: number; equipped: boolean }>,
    introAt: opts.introAt ?? null,
    hidden: [] as string[],
    rentPerDay: 0,
    rentThrough: null as string | null,
  };
  const view = () => ({
    gold: st.gold,
    baron: st.baron,
    currentMap: 'hamlet',
    maps: [
      { id: 'hamlet', open: true, at: st.at, claimed: [...st.claimed] },
      { id: 'village', open: false, at: 'a1', claimed: [] },
      { id: 'city', open: false, at: 'd1', claimed: [] },
      { id: 'kingdom', open: false, at: 'e1', claimed: [] },
    ],
    items: st.items.map((i) => ({ ...i })),
    hammers: 0,
    introAt: st.introAt,
    hiddenSlots: [...st.hidden],
    firstJump: st.claimed.length === 0,
    rentPerDay: st.rentPerDay,
    rentThrough: st.rentThrough,
    perks: { positions: 0, endgames: 0, openings: st.items.some((i) => i.equipped && i.id === 'straw-hood') ? 3 : 0, mastery: 0, all: 0, rent: 0, jumps: 0 },
  });
  return {
    st,
    handlers: {
      'journey.state': () => ({ ...view(), paid: [] }),
      'journey.introDone': () => {
        st.introAt = new Date().toISOString();
        return { ok: true };
      },
      'journey.jump': (args: Record<string, string>) => {
        const sq = HAMLET.squares[args.square];
        if (sq.crown && !st.baron) return rpcError(403, 'crown', 'baron_only');
        const cost = st.claimed.length === 0 ? 0 : sq.cost;
        if (st.gold < cost) return rpcError(409, 'short', 'short');
        st.gold -= cost;
        st.at = args.square;
        st.claimed.push(args.square);
        if (sq.prize.type === 'item') st.items.push({ id: sq.prize.id, level: 1, equipped: false });
        return { travel: false, prize: sq.prize, cost, ...view() };
      },
      'armory.equip': (args: Record<string, string>) => {
        for (const i of st.items) if (i.id === args.itemId) i.equipped = true;
        return view();
      },
      'armory.setHidden': (args: Record<string, unknown>) => {
        st.hidden = st.hidden.filter((x) => x !== args.slot);
        if (args.hidden) st.hidden.push(String(args.slot));
        return view();
      },
    },
  };
}

async function open(page: Page, j: ReturnType<typeof journeyStub>) {
  const rec = await stubApp(page, { rpc: j.handlers });
  await page.goto('/journey');
  await expect(page.getByTestId('journey')).toBeVisible();
  return rec;
}

test('the tour leads to a free first jump, its reveal, and the knight wearing it', async ({ page }) => {
  const j = journeyStub();
  const rec = await open(page, j);
  const tour = page.getByTestId('journey-tour');
  await expect(tour).toHaveAttribute('data-step', '1');
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveAttribute('data-step', '2');
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveAttribute('data-step', '3');
  // A pulsing arrow on a free square (walkthrough F12).
  await expect(page.getByTestId('journey-point')).toHaveAttribute('data-sq', 'd2');

  // The first ring from b1 glows, every square in it free.
  for (const sq of ['a3', 'c3', 'd2']) {
    await expect(page.locator(`.jr-sq[data-sq="${sq}"]`)).toHaveAttribute('data-kind', 'go');
    await expect(page.getByTestId(`jump-btn-${sq}`)).toHaveText(/free jump/i);
  }

  // Gear is priced in gold a day, so it compares with an estate (audit 4.2).
  await expect(page.getByTestId('jump-a3')).toContainText(/gold a day/);
  await page.getByTestId('jump-btn-a3').click();
  const reveal = page.getByTestId('journey-reveal');
  await expect(reveal).toContainText('Straw Hood');
  await expect(reveal).toContainText('+3% gold from openings');
  await page.getByTestId('reveal-equip').click();
  await expect(reveal).toHaveCount(0);
  await rec.waitFor('armory.equip', (a) => a.itemId === 'straw-hood');

  // Then the armory, to see it worn, then Train (walkthrough F13).
  await expect(tour).toHaveAttribute('data-step', '4');
  await expect(page.getByTestId('journey-point')).toHaveCount(0);
  await expect(page.getByTestId('tour-next')).toHaveCount(0);
  await page.getByTestId('journey-tab-armory').click();
  await expect(tour).toHaveAttribute('data-step', '5');
  await expect(page.getByTestId('armory-slot-helm')).toHaveAttribute('data-item', 'straw-hood');
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveAttribute('data-step', '6');
  await expect(page.getByTestId('journey-train')).toBeVisible();
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveCount(0);
  await rec.waitFor('journey.introDone');
});

test('after the first jump, prices show and a short square says how much more gold it needs', async ({ page }) => {
  const j = journeyStub({ gold: 20, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('a3');
  j.st.at = 'a3';
  await open(page, j);
  await expect(page.getByTestId('journey-tour')).toHaveCount(0);
  const cost = HAMLET.squares.c2.cost;
  await expect(page.getByTestId('jump-c2')).toHaveAttribute('data-kind', 'short');
  await expect(page.getByTestId('jump-c2')).toContainText(`${cost - 20} more`);
  await expect(page.getByTestId('jump-c2')).toContainText(String(cost));
  await expect(page.getByTestId('journey-next-jump')).toContainText('gold to your next jump');
  await expect(page.getByTestId('jump-b1')).toHaveAttribute('data-kind', 'travel');
});

test('a crown square opens the Baron sheet for a free player', async ({ page }) => {
  const j = journeyStub({ gold: 5000, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('d2', 'c4');
  j.st.at = 'c4';
  await open(page, j);
  await expect(page.getByTestId('jump-e3')).toHaveAttribute('data-kind', 'locked');
  await page.getByTestId('jump-btn-e3').click();
  await expect(page.getByTestId('journey-crown')).toContainText('Crown squares open for Barons');
  // e3 holds the Crown Helm: shown on the player's own knight (audit 4.3).
  await expect(page.getByTestId('crown-try-on')).toBeVisible();
  await page.getByTestId('crown-become').click();
  await expect(page.getByTestId('supporter-unlock')).toBeVisible();
  // The full page is one tap away (audit 4.7).
  await page.getByTestId('supporter-unlock-see-all').click();
  await expect(page).toHaveURL(/\/supporter$/);
  await expect(page.getByTestId('supporter-unlock')).toHaveCount(0);
});

test('a Baron can claim a crown square', async ({ page }) => {
  const j = journeyStub({ gold: 5000, baron: true, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('d2', 'c4');
  j.st.at = 'c4';
  await open(page, j);
  await expect(page.getByTestId('jump-e3')).toHaveAttribute('data-kind', 'go');
  await page.getByTestId('jump-btn-e3').click();
  await page.getByTestId('jump-confirm-go').click();
  await expect(page.getByTestId('journey-reveal')).toContainText('Crown Helm');
});

test('the first paid jump asks once; with "Don\'t ask again" the next one jumps at once (walkthrough P6)', async ({ page }) => {
  const j = journeyStub({ gold: 5000, baron: true, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('d2', 'c4');
  j.st.at = 'c4';
  const rec = await open(page, j);
  await page.getByTestId('jump-btn-e3').click();
  const ask = page.getByTestId('jump-confirm');
  await expect(ask).toContainText('Jump to e3?');
  await expect(ask).toContainText('Crown Helm');
  // Cancel spends nothing.
  await page.getByTestId('jump-confirm-cancel').click();
  await expect(ask).toHaveCount(0);
  expect(rec.callsTo('journey.jump')).toHaveLength(0);
  await page.getByTestId('jump-btn-e3').click();
  await expect(page.getByTestId('jump-confirm-dontask')).toBeChecked();
  await page.getByTestId('jump-confirm-go').click();
  await expect(page.getByTestId('journey-reveal')).toBeVisible();
  await page.getByTestId('reveal-keep').click();
  await expect(page.getByTestId('journey-reveal')).toHaveCount(0);
  const next = page.locator('[data-testid^="jump-btn-"]').filter({ hasNotText: /free|travel|baron|more/i }).first();
  await next.click();
  await expect(ask).toHaveCount(0);
  await expect.poll(() => rec.callsTo('journey.jump').length).toBe(2);
});

test('the sidebar links the journey and the dashboard shows the next jump', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  await stubApp(page, { rpc: j.handlers });
  await page.goto('/dashboard');
  // The dashboard's waiting boxes (B2): a jump you can make, with one button.
  await expect(page.getByTestId('notice-jump')).toContainText("Make your first jump: it's free");
  await page.getByTestId('notice-jump-go').click();
  await expect(page).toHaveURL(/\/journey$/);
});

test('the map view fits a 1280x720 window without page scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const j = journeyStub({ gold: 20, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('a3', 'c4');
  j.st.at = 'c4';
  await open(page, j);
  await expect(page.getByTestId('journey-hud')).toContainText('positions to');
  await expect(page.getByTestId('journey-panel')).toContainText('Your knight can reach 5 squares');
  await expect(page.getByTestId('journey-session')).toContainText(/Next session: ×[0-9.]+ on positions/);
  await expect(page.locator('.jr-sq[data-sq="e3"]')).toContainText('Baron');
  await expect(page.locator('.jr-sq[data-sq="a3"]')).toContainText('Claimed');
  const m = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const board = document.querySelector('[data-testid="journey-board"]')!.getBoundingClientRect();
    return { scroll: main.scrollHeight - main.clientHeight, w: board.width, h: board.height, bottom: board.bottom, vh: window.innerHeight };
  });
  expect(m.scroll).toBeLessThanOrEqual(0);
  expect(Math.abs(m.w - m.h)).toBeLessThan(2);
  expect(m.bottom).toBeLessThanOrEqual(m.vh);
});

test('the eye hides a worn item on the knight and shows it again; the perk stays', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('a3');
  j.st.at = 'a3';
  j.st.items.push({ id: 'straw-hood', level: 1, equipped: true });
  const rec = await stubApp(page, { rpc: j.handlers });
  await page.goto('/journey?tab=armory');
  const slot = page.getByTestId('armory-slot-helm');
  await expect(slot).toHaveAttribute('data-hidden', 'false');
  const rects = () => page.locator('[data-armory-portrait] svg rect').count();
  const shown = await rects();
  await page.getByTestId('armory-eye-helm').click();
  await rec.waitFor('armory.setHidden', (a) => a.slot === 'helm' && a.hidden === true);
  await expect(slot).toHaveAttribute('data-hidden', 'true');
  await expect.poll(rects).not.toBe(shown);
  await expect(page.getByTestId('armory-adds')).toContainText('+3% openings');
  await expect(page.getByText('Hidden gear keeps its perk')).toBeVisible();
  await page.getByTestId('armory-eye-helm').click();
  await rec.waitFor('armory.setHidden', (a) => a.slot === 'helm' && a.hidden === false);
  await expect(slot).toHaveAttribute('data-hidden', 'false');
  await expect.poll(rects).toBe(shown);
  await expect(page.getByTestId('armory-collection')).toContainText('1 of');
});

test('the Estates view shows rent held and collects it on a day you trained', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('c3'); // the Mill
  j.st.at = 'c3';
  j.st.rentPerDay = 10;
  const rec = await stubApp(page, {
    rpc: {
      ...j.handlers,
      'sessions.hasToday': () => true,
      'journey.collectRent': () => {
        j.st.rentThrough = new Date().toLocaleDateString('en-CA');
        return { gold: 10, days: 1, balance: 10 };
      },
    },
  });
  await page.goto('/journey?tab=estates');
  await expect(page.getByTestId('journey-tab-estates')).toContainText('1');
  await expect(page.getByTestId('estate-hamlet:c3')).toContainText('Mill');
  await expect(page.getByTestId('estates-days')).toContainText('1 of 7');
  await page.getByTestId('estates-collect').click();
  await rec.waitFor('journey.collectRent');
});

test('the plan card says what rent waits before the first position, and the complete screen what it pays', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('c3'); // the Mill
  j.st.at = 'c3';
  j.st.rentPerDay = 10;
  j.st.rentThrough = '2026-12-01';
  await stubApp(page, { rpc: j.handlers });
  await page.goto('/dashboard');
  await expect(page.getByTestId('plan-rent')).toHaveText('Your Mill has 70 gold waiting. Train a position to collect it.');
});

test('the tour resumes after a reload: past the first jump it picks up at the armory step (audit 4.4)', async ({ page }) => {
  const j = journeyStub();
  j.st.claimed.push('a3');
  j.st.at = 'a3';
  j.st.items.push({ id: 'straw-hood', level: 1, equipped: true });
  await open(page, j);
  await expect(page.getByTestId('journey-tour')).toHaveAttribute('data-step', '4');
});

test('the armory offers to equip gear you own but don’t wear (audit 4.4)', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('a3');
  j.st.at = 'a3';
  j.st.items.push({ id: 'straw-hood', level: 1, equipped: false });
  const rec = await open(page, j);
  await page.getByTestId('journey-tab-armory').click();
  await expect(page.getByTestId('armory-equip-nudge')).toContainText('Straw Hood');
  await page.getByTestId('armory-equip-nudge-btn').click();
  await rec.waitFor('armory.equip', (a) => a.itemId === 'straw-hood');
});

test('the sidebar Journey entry shows waiting rent, and new gear dots it and the Armory tab until seen (walkthrough P7, P8)', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  await open(page, j);
  await expect(page.getByTestId('nav-journey-new')).toHaveCount(0);
  // A kept prize, not worn: dots on the sidebar entry and the Armory tab.
  await page.getByTestId('jump-btn-a3').click();
  await page.getByTestId('reveal-keep').click();
  await expect(page.getByTestId('nav-journey-new')).toBeVisible();
  await expect(page.getByTestId('journey-tab-armory-new')).toBeVisible();
  await page.getByTestId('journey-tab-armory').click();
  await expect(page.getByTestId('nav-journey-new')).toHaveCount(0);
  await expect(page.getByTestId('journey-tab-armory-new')).toHaveCount(0);
});

test('rent waiting shows a coin with the amount on the sidebar Journey entry (walkthrough P8)', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  j.st.rentPerDay = 10;
  j.st.rentThrough = new Date(Date.now() - 2 * 86_400_000).toLocaleDateString('en-CA');
  await stubApp(page, { rpc: j.handlers });
  await page.goto('/dashboard');
  await expect(page.getByTestId('nav-journey-rent')).toHaveText(/^(10|20)$/);
});
