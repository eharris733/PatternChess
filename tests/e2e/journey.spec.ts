import { expect, test, type Page } from '@playwright/test';
import { stubApp, rpcError } from './helpers/api';
import { mapById } from '../../src/lib/journey';

// The knight's journey (/journey): the first-visit tour, a free first jump
// with its prize reveal, equipping from the reveal and the armory, gold-short
// squares, crown squares for Barons, and the "next jump" nudge. The server's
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
    firstJump: st.claimed.length === 0,
    rentPerDay: 0,
    rentThrough: null,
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

  // The first ring from b1 glows, every square in it free.
  for (const sq of ['a3', 'c3', 'd2']) {
    await expect(page.locator(`.jr-sq[data-sq="${sq}"]`)).toHaveAttribute('data-kind', 'go');
    await expect(page.getByTestId(`jump-btn-${sq}`)).toHaveText(/free jump/i);
  }

  await page.getByTestId('jump-btn-a3').click();
  const reveal = page.getByTestId('journey-reveal');
  await expect(reveal).toContainText('Straw Hood');
  await expect(reveal).toContainText('+3% gold from openings');
  await page.getByTestId('reveal-equip').click();
  await expect(reveal).toHaveCount(0);
  await rec.waitFor('armory.equip', (a) => a.itemId === 'straw-hood');

  await expect(tour).toHaveAttribute('data-step', '4');
  await page.getByTestId('tour-next').click();
  await page.getByTestId('tour-next').click();
  await expect(tour).toHaveCount(0);
  await rec.waitFor('journey.introDone');

  await page.getByTestId('journey-tab-armory').click();
  await expect(page.getByTestId('armory-slot-helm')).toContainText('Straw Hood');
});

test('after the first jump, prices show and a short square says how much more gold it needs', async ({ page }) => {
  const j = journeyStub({ gold: 20, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('a3');
  j.st.at = 'a3';
  await open(page, j);
  await expect(page.getByTestId('journey-tour')).toHaveCount(0);
  const cost = HAMLET.squares.c2.cost;
  await expect(page.getByTestId('jump-c2')).toHaveAttribute('data-kind', 'short');
  await expect(page.getByTestId('jump-c2')).toContainText(`${cost - 20} more gold`);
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
  await page.getByTestId('crown-become').click();
  await expect(page.getByTestId('supporter-unlock')).toBeVisible();
});

test('a Baron can claim a crown square', async ({ page }) => {
  const j = journeyStub({ gold: 5000, baron: true, introAt: '2026-12-01T00:00:00.000Z' });
  j.st.claimed.push('d2', 'c4');
  j.st.at = 'c4';
  await open(page, j);
  await expect(page.getByTestId('jump-e3')).toHaveAttribute('data-kind', 'go');
  await page.getByTestId('jump-btn-e3').click();
  await expect(page.getByTestId('journey-reveal')).toContainText('Crown Helm');
});

test('the sidebar links the journey and the dashboard shows the next jump', async ({ page }) => {
  const j = journeyStub({ introAt: '2026-12-01T00:00:00.000Z' });
  await stubApp(page, { rpc: j.handlers });
  await page.goto('/dashboard');
  await expect(page.getByTestId('journey-nudge')).toContainText("Make your first jump: it's free");
  await page.getByTestId('journey-nudge').click();
  await expect(page).toHaveURL(/\/journey$/);
});
