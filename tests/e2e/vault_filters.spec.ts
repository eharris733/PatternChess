import { expect, test, type Page } from '@playwright/test';
import { stubApp, stubSession } from './helpers/api';

// Vault filter bar + expandable blunder-position thumbnails.
// Stubs the session and the games/blunders RPCs so no real user is needed.

const NOW = new Date().toISOString();

function gameRow(overrides: Record<string, unknown>) {
  return {
    user_id: 'e2e-user',
    platform: 'lichess',
    username: 'hero',
    pgn: '1. e4 e5 *',
    time_control: '600+5',
    rated: true,
    played_at: NOW,
    created_at: NOW,
    eco: null,
    opening_name: null,
    user_rating: 1500,
    opponent_rating: 1500,
    clock_per_ply: null,
    total_plies: 40,
    parsed_metadata_at: null,
    ...overrides,
  };
}

// game-a: analyzed, 2 blunders, user won as black.
// game-b: analyzed, clean, user lost as white.
// game-c: not yet analyzed.
const GAMES = [
  gameRow({
    id: 'game-a',
    opponent: 'MagnusFan',
    user_color: 'black',
    result: '0-1',
    analyzed_at: NOW,
    opening_name: 'Sicilian Defense',
    played_at: '2026-08-20T12:00:00Z',
  }),
  gameRow({
    id: 'game-b',
    opponent: 'CleanPlayer',
    user_color: 'white',
    result: '0-1',
    analyzed_at: NOW,
    opening_name: 'Italian Game',
    played_at: '2026-08-22T12:00:00Z',
  }),
  gameRow({
    id: 'game-c',
    platform: 'chess.com',
    opponent: 'MysteryMan',
    user_color: 'white',
    result: 'win',
    analyzed_at: null,
    played_at: '2026-08-25T12:00:00Z',
  }),
];

function blunderRow(overrides: Record<string, unknown>) {
  return {
    user_id: 'e2e-user',
    game_id: 'game-a',
    eval_before: 50,
    eval_after: -350,
    eval_swing: 400,
    side_to_move: 'b',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: NOW,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: NOW,
    phase: 'middlegame',
    solution_line: null,
    kind: 'tactic',
    drill_data: null,
    analysis_depth: 12,
    retired_at: null,
    ...overrides,
  };
}

const BLUNDERS = [
  blunderRow({
    id: 'blunder-1',
    fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
    move_number: 1,
    played_move: 'g8f6',
    correct_moves: [{ move: 'e7e5', eval: -20 }],
    motifs: ['allowedFork'],
    phase: 'opening',
  }),
  blunderRow({
    id: 'blunder-2',
    fen: 'r1bqkb1r/ppp2ppp/2n2n2/3Pp1N1/2B5/8/PPPP1PPP/RNBQK2R b KQkq - 0 5',
    move_number: 5,
    played_move: 'f6d5',
    correct_moves: [{ move: 'c6a5', eval: -40 }],
    motifs: ['leftPieceHanging'],
  }),
];

// Solved on every rung of the ladder: the Mastered tab's only position.
const MASTERED = blunderRow({
  id: 'blunder-3',
  game_id: 'game-c',
  fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
  move_number: 2,
  played_move: 'f7f6',
  correct_moves: [{ move: 'b8c6', eval: -30 }],
  motifs: [],
  cycle_number: 4,
  times_attempted: 4,
  times_correct: 4,
  last_drilled_at: NOW,
});

async function stubVault(page: Page, opts: { profile?: Record<string, unknown>; rpc?: NonNullable<Parameters<typeof stubApp>[1]>['rpc'] } = {}) {
  // Seeded rows answer games.list, blunders.allLive / forGames / countsByGame
  // with the server's filters.
  await stubApp(page, {
    games: GAMES,
    blunders: [...BLUNDERS, MASTERED],
    ...opts,
  });
}

test('vault tabs list blunders and mastered positions, each shareable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await stubVault(page);
  await page.goto('/vault');

  // The Chronicle (games) is the default tab; Blunders lists every tactic, whatever its progress.
  await expect(page.getByTestId('vault-tab-games')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('vault-tab-blunders').click();
  await expect(page).toHaveURL(/tab=blunders/);
  await expect(page.getByTestId('vault-tab-blunders')).toHaveAttribute('aria-selected', 'true');
  const cards = page.getByTestId('vault-position');
  await expect(cards).toHaveCount(3);
  await page.getByRole('group', { name: 'Filter by progress' }).getByRole('button', { name: /Mastered/ }).click();
  await expect(cards).toHaveCount(1);

  // Share opens the one puzzle dialog with a playable link.
  await cards.first().getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Share this puzzle' });
  await expect(share.getByLabel('Share link')).toHaveValue(/\/p\?d=/);
  await share.getByRole('button', { name: 'Close' }).click();

  // Mastered: only the position solved on every rung.
  await page.getByTestId('vault-tab-mastered').click();
  await expect(page).toHaveURL(/tab=mastered/);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Move 2 · f6?');

  // The repertoire tab is gone (2026-12-16 review, item 6).
  await expect(page.getByTestId('vault-tab-repertoire')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('the Chronicle lists each game as a record that opens its review', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await stubVault(page, {
    rpc: {
      'brilliancies.list': () => [
        { id: 'br-1', game_id: 'game-b', ply: 8, fen: 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', played_uci: 'f3e5', played_san: 'Nxe5', best_uci: 'f3e5', eval_before: 222, eval_after: -235, sacrifice_pawns: 5, class: 'brilliant', source: 'analysis', created_at: NOW },
      ],
    },
  });
  await page.goto('/vault');

  const rows = page.getByTestId('vault-game');
  await expect(rows).toHaveCount(3);
  // Newest first: MysteryMan (won, not analyzed), CleanPlayer (lost, one brilliant move), MagnusFan (won as Black, 2 blunders).
  await expect(rows.nth(0)).toHaveAttribute('data-outcome', 'win');
  await expect(rows.nth(0)).toContainText('Victory');
  await expect(rows.nth(0)).toContainText('Not analyzed');
  await expect(rows.nth(1)).toContainText('Defeat');
  await expect(rows.nth(1)).toContainText('Italian Game');
  await expect(rows.nth(1).getByTestId('vault-game-brilliant')).toHaveText('1 brilliant');
  await expect(rows.nth(2)).toContainText('vs MagnusFan');
  await expect(rows.nth(2)).toContainText('Sicilian Defense');
  await expect(rows.nth(2)).toContainText('Rapid 10+5');
  await expect(rows.nth(2).getByRole('button', { name: /2 blunders/ })).toBeVisible();

  // The record itself opens the game review.
  await rows.nth(2).getByTestId('vault-game-link').click();
  await expect(page).toHaveURL(/\/review\/game-a$/);

  expect(errors).toEqual([]);
});

test('vault filter pills, search, and sort narrow the game list', async ({ page }) => {
  await stubVault(page);
  await page.goto('/vault?tab=games');

  // All three games render with their blunder labels.
  await expect(page.getByText('MagnusFan')).toBeVisible();
  await expect(page.getByText('CleanPlayer')).toBeVisible();
  await expect(page.getByText('MysteryMan')).toBeVisible();
  await expect(page.getByRole('button', { name: /2 blunders/ })).toBeVisible();

  // Pills carry per-bucket counts.
  const hasBlunders = page.getByRole('button', { name: 'Has blunders 1' });
  await expect(hasBlunders).toBeVisible();
  await expect(page.getByRole('button', { name: 'No blunders 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Not analyzed 1' })).toBeVisible();

  // "Has blunders" leaves only the blunder game.
  await hasBlunders.click();
  await expect(page.getByText('CleanPlayer')).not.toBeVisible();
  await expect(page.getByText('MysteryMan')).not.toBeVisible();
  await expect(page.getByText('MagnusFan')).toBeVisible();
  await expect(page.getByText('Showing 1 of 3 games')).toBeVisible();

  // Clear filters restores everything.
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText('CleanPlayer')).toBeVisible();

  // Search matches opponent and opening names.
  const search = page.getByLabel('Search games');
  await search.fill('italian');
  await expect(page.getByText('CleanPlayer')).toBeVisible();
  await expect(page.getByText('MagnusFan')).not.toBeVisible();
  await search.fill('');

  // "Most blunders" sorts the blunder game to the top.
  await page.getByLabel('Sort games').selectOption('blunders');
  await expect(page.locator('li').filter({ hasText: 'vs' }).first()).toContainText(
    'MagnusFan',
  );
});

test('expanding a game shows blunder thumbnails and a position preview modal', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await stubVault(page);
  await page.goto('/vault?tab=games');

  await page.getByRole('button', { name: /2 blunders/ }).click();

  // Two mini boards render with move labels (played move in case-correct SAN).
  await expect(page.getByText('Nf6?')).toBeVisible();
  await expect(page.getByText('Nxd5?')).toBeVisible();
  await expect(page.locator('cg-board')).toHaveCount(2);

  // Clicking a thumbnail opens the larger preview with played/best moves.
  await page.getByRole('button', { name: /Move 5/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Blunder position' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Nxd5?')).toBeVisible();
  await expect(dialog.getByText('Na5')).toBeVisible();
  await expect(dialog.getByText('Left a piece hanging')).toBeVisible();
  await expect(dialog.getByText('Black to move', { exact: false })).toBeVisible();

  // Close via the X button; thumbnails stay expanded.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('cg-board')).toHaveCount(2);

  // Collapse hides the boards again.
  await page.getByRole('button', { name: /2 blunders/ }).click();
  await expect(page.locator('cg-board')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('a shared puzzle link carries the invite code and says what a sign-up earns', async ({ page }) => {
  await stubVault(page, { profile: { referral_code: 'abcd1234' } });
  await page.goto('/vault?tab=blunders');
  await expect(page.getByTestId('share-reward-tag')).toHaveCount(3);
  await page.getByTestId('vault-position').first().getByRole('button', { name: /Share/ }).click();
  const share = page.getByRole('dialog', { name: 'Share this puzzle' });
  await expect(share.getByLabel('Share link')).toHaveValue(/\/p\?d=[^&]+&ref=abcd1234$/);
  await expect(share.getByTestId('share-referral-reward')).toContainText('3 months as a Baron, free');
  await expect(share.getByTestId('share-referral-reward')).toContainText('They get a month too.');

  // The friend opening it (signed out) has the code saved for their sign-up.
  const link = await share.getByLabel('Share link').inputValue();
  await stubSession(page, null);
  await page.goto(new URL(link).pathname + new URL(link).search);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pc:ref'))).toBe('abcd1234');
});

test('a paying Supporter gets the invite code on the link but no reward pitch', async ({ page }) => {
  await stubVault(page, {
    profile: { referral_code: 'abcd1234' },
    rpc: { 'supporters.mine': () => ({ status: 'active', current_period_end: null, cancel_at_period_end: false }) },
  });
  await page.goto('/vault?tab=blunders');
  await page.getByTestId('vault-position').first().getByRole('button', { name: /Share/ }).click();
  const share = page.getByRole('dialog', { name: 'Share this puzzle' });
  await expect(share.getByLabel('Share link')).toHaveValue(/&ref=abcd1234$/);
  await expect(share.getByTestId('share-referral-reward')).toHaveCount(0);
  await expect(page.getByTestId('share-reward-tag')).toHaveCount(0);
});
