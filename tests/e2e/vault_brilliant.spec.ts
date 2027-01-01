import { expect, test } from '@playwright/test';
import { stubApp } from './helpers/api';

// Vault "Brilliant" tab: Brilliant / Great moves from the player's games,
// filterable, each linking to its game review.

const NOW = new Date().toISOString();
const row = (over: Record<string, unknown>) => ({
  id: 'br-1',
  game_id: 'game-a',
  ply: 8,
  fen: 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5',
  played_uci: 'f3e5',
  played_san: 'Nxe5',
  best_uci: 'f3e5',
  eval_before: 222,
  eval_after: -235,
  sacrifice_pawns: 5,
  class: 'brilliant',
  source: 'analysis',
  created_at: NOW,
  ...over,
});

test('lists brilliant and great moves, filters them, and links to the review', async ({ page }) => {
  await stubApp(page, {
    rpc: {
      'brilliancies.list': () => [
        row({}),
        row({ id: 'br-2', ply: 9, played_uci: 'g5g2', played_san: 'Qxg2', class: 'great', source: 'review', sacrifice_pawns: 0,
          fen: 'r1b1kbnr/pppp1Npp/8/6q1/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 5', eval_before: 705, eval_after: -740 }),
      ],
    },
  });
  await page.goto('/vault?tab=brilliant');
  await expect(page.getByTestId('vault-brilliance')).toHaveCount(2);
  await expect(page.getByText('5. Nxe5')).toBeVisible();
  await expect(page.getByText('Eval +2.2 → +2.4')).toBeVisible();
  await page.getByTestId('brilliant-filter-great').click();
  await expect(page.getByTestId('vault-brilliance')).toHaveCount(1);
  await expect(page.getByTestId('brilliance-class')).toHaveText('Great');
  await expect(page.getByText('5… Qxg2')).toBeVisible();
  await expect(page.getByTestId('brilliance-review')).toHaveAttribute('href', '/review/game-a?ply=9');
});

test('shows an empty state with no brilliant moves', async ({ page }) => {
  await stubApp(page, {});
  await page.goto('/vault?tab=brilliant');
  await expect(page.getByTestId('vault-brilliant-empty')).toBeVisible();
  await expect(page.getByTestId('vault-tab-brilliant')).toHaveAttribute('aria-selected', 'true');
});

test('says older games are still being checked while the backfill has some left', async ({ page }) => {
  await stubApp(page, { rpc: { 'brilliancies.unscannedCount': () => ({ count: 12 }) } });
  await page.goto('/vault?tab=brilliant');
  await expect(page.getByTestId('vault-brilliant-empty')).toBeVisible();
  await expect(page.getByTestId('vault-brilliant-checking')).toHaveText('Checking your older games for brilliant moves…');
});

test('a mating sacrifice reads Checkmate, never #0', async ({ page }) => {
  await stubApp(page, {
    rpc: {
      'brilliancies.list': () => [row({ eval_before: 9999, eval_after: -10000 })],
      'brilliancies.unscannedCount': () => ({ count: 3 }),
    },
  });
  await page.goto('/vault?tab=brilliant');
  await expect(page.getByText('Eval #1 → Checkmate')).toBeVisible();
  await expect(page.getByTestId('vault-brilliant-checking')).toBeVisible();
});
