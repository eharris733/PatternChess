import { expect, test, type Page } from '@playwright/test';
import { stubApp, rpcError, type RpcHandlers } from './helpers/api';

// The cosmetics shop and achievement gold (2026-12-30): themes, piece sets and
// flair titles are bought with gold (src/lib/cosmeticShop.ts), and each
// achievement pays gold once after the server checks it.

async function stub(page: Page, opts: { balance?: number; owned?: string[]; rpc?: RpcHandlers } = {}) {
  let balance = opts.balance ?? 0;
  const owned = new Set(opts.owned ?? []);
  const rec = await stubApp(page, {
    profile: { lichess_username: 'tester' },
    gameCount: 3,
    rpc: {
      'gold.state': () => ({ balance, rank: 1, paid: [] }),
      'cosmetics.owned': () => ({ owned: [...owned] }),
      'cosmetics.buy': (a) => {
        const price = a.id === 'walnut' ? 250 : 600;
        if (balance < price) return rpcError(409, 'not enough gold', 'short');
        balance -= price;
        owned.add(`${a.kind}:${a.id}`);
        return { charged: price, balance };
      },
      ...opts.rpc,
    },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
    // No achievement payout on load unless a test asks for one.
    sessionStorage.setItem('pc:ach-payout:e2e-user', '1');
  });
  return rec;
}

const patches = (rec: Awaited<ReturnType<typeof stub>>) => rec.callsTo('profile.update').map((c) => c.args.patch as Record<string, unknown>);

test('a theme is bought with gold, then worn; a short balance says how much more', async ({ page }) => {
  const rec = await stub(page, { balance: 300 });
  await page.goto('/profile#look');
  const look = page.getByTestId('look-section');
  await look.getByTestId('look-theme-toggle').click();
  // Free themes show no price; sold ones show theirs.
  await expect(look.getByTestId('theme-price-walnut')).toContainText('250');
  await expect(look.getByTestId('theme-price-default')).toHaveCount(0);
  await expect(look.getByText(/Unlocks at/)).toHaveCount(0);
  // Free first, then by price (audit 4.12).
  const order = await look.locator('[data-testid^="theme-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.replace('theme-option-', '')));
  expect(order.slice(5)).toEqual(['walnut', 'slate', 'rose', 'tournament', 'midnight']);

  // Too dear: how much more, and a way to earn it. The box is in view (audit 4.12).
  await look.getByTestId('theme-option-midnight').click();
  const bar = look.getByTestId('shop-buy-bar');
  await expect(bar).toBeInViewport();
  await expect(bar).toContainText('Midnight theme');
  await expect(bar.getByTestId('shop-train')).toHaveAttribute('href', '/training');
  await expect(bar).toContainText('600 more gold');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'midnight');

  // Affordable: Buy spends the gold, then wears it.
  await look.getByTestId('theme-option-walnut').click();
  await bar.getByTestId('shop-buy').click();
  await expect.poll(() => rec.callsTo('cosmetics.buy').map((c) => c.args)).toEqual([{ kind: 'theme', id: 'walnut' }]);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'walnut');
  await expect.poll(() => patches(rec)).toContainEqual({ theme: 'walnut' });
  await expect(look.getByTestId('shop-buy-bar')).toHaveCount(0);
  await expect(look.getByTestId('theme-price-walnut')).toHaveCount(0);
});

test('an owned piece set is worn at once, and the classic set is free', async ({ page }) => {
  const rec = await stub(page, { owned: ['pieceSet:chessnut'] });
  await page.goto('/profile#look');
  const look = page.getByTestId('look-section');
  await look.getByTestId('look-pieces-toggle').click();
  await expect(look.getByTestId('piece-set-price-chessnut')).toHaveCount(0);
  await look.getByTestId('piece-set-option-chessnut').click();
  await expect(page.locator('html')).toHaveAttribute('data-piece-set', 'chessnut');
  await expect.poll(() => patches(rec)).toContainEqual({ piece_set: 'chessnut' });
  await look.getByTestId('piece-set-option-cburnett').click();
  await expect.poll(() => patches(rec)).toContainEqual({ piece_set: null });
  // Story sets still come from The Lord of the Board.
  await expect(look.getByTestId('piece-set-option-chaos')).toHaveAttribute('data-locked', 'true');
  await expect(look.getByTestId('piece-set-price-fantasy')).toBeVisible();
});

test('achievement tiles show their gold, and a collect is celebrated with a tally', async ({ page }) => {
  let ready = [{ id: 'connect-lichess', amount: 25 }, { id: 'review-1', amount: 25 }];
  const rec = await stub(page, {
    rpc: {
      'achievements.ready': () => ({ ready, collected: [] }),
      'achievements.collect': () => {
        const paid = ready;
        ready = [];
        return { paid, total: 50, balance: 50, ready: [] };
      },
    },
  });
  await page.goto('/achievements');
  await expect(page.getByTestId('achievement-gold-streak-100')).toContainText('500');
  await expect(page.getByTestId('achievement-gold-connect-lichess')).toContainText('25');
  // Nothing pays on its own: the gold waits for Collect.
  await expect(page.getByTestId('achievements-ready-bar')).toContainText('2 achievements ready to collect');
  expect(rec.callsTo('achievements.collect')).toHaveLength(0);
  await page.getByTestId('achievements-collect-all').click();
  const toast = page.getByTestId('achievement-gold-toast');
  await expect(toast).toContainText('+50 gold');
  // Named, and clear of the board: at the top of the screen (audit 4.6).
  await expect(page.getByTestId('achievement-gold-toast-name')).toHaveText('Lichess Linked and 1 more');
  const box = await toast.boundingBox();
  expect(box!.y).toBeLessThan(200);
});
