import { expect, test, type Page } from '@playwright/test';
import { stubApp, type RpcRecorder } from './helpers/api';

// /openings first screen (2026-12-16 review, item 6): the four most-played
// openings as cards with their score, "Work on this" / "Leave out of plan",
// and the first visit's three tips.

const CARO_FEN = 'rn1qkbnr/pp2pppp/2p5/3pPb2/3P4/5N2/PPP2PPP/RNBQKB1R b KQkq - 1 4';
const CARO_EPD = 'rn1qkbnr/pp2pppp/2p5/3pPb2/3P4/5N2/PPP2PPP/RNBQKB1R b KQkq -';
const CARO_PGN = '1. e4 c6 2. d4 d5 3. e5 Bf5 4. Nf3 h6 5. Bd3 Bxd3 6. Qxd3 e6 *';

let n = 0;
function game(family: string, color: 'white' | 'black', outcome: 'W' | 'L' | 'D', pgn = '1. e4 e5 *') {
  n++;
  const result = outcome === 'D' ? '1/2-1/2' : (outcome === 'W') === (color === 'white') ? '1-0' : '0-1';
  return {
    id: `g${String(n).padStart(3, '0')}`,
    user_id: 'e2e-user',
    platform: 'lichess',
    external_game_id: `ext${n}`,
    pgn,
    result,
    user_color: color,
    opponent: 'Rival',
    time_control: '600+0',
    rated: true,
    user_rating: 1500,
    opening_family: family,
    played_at: new Date(Date.UTC(2026, 10, 1 + n)).toISOString(),
    analyzed_at: '2026-12-01T00:00:00.000Z',
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

const games = (family: string, color: 'white' | 'black', results: string, pgn?: string) =>
  results.split('').map((r) => game(family, color, r as 'W' | 'L' | 'D', pgn));

const GAMES = [
  ...games('Caro-Kann Defense', 'black', 'LLWLDLWLLW', CARO_PGN),
  ...games('Vienna Game', 'white', 'WWLWWWLW'),
  ...games('Sicilian Defense', 'black', 'WLWLWL'),
  ...games("Queen's Pawn Game", 'white', 'WLWWL'),
  ...games("King's Pawn Game", 'white', 'WL'),
];
const CARO_IDS = GAMES.filter((g) => g.opening_family === 'Caro-Kann Defense').map((g) => g.id);

const THEORY = [
  { uci: 'e7e6', san: 'e6', games: 710, share: 71, moverWinPct: 40, tier: 'otb' },
  { uci: 'c6c5', san: 'c5', games: 140, share: 14, moverWinPct: 38, tier: 'otb' },
];

function deviation(gameId: string) {
  return {
    id: `d-${gameId}`,
    user_id: 'e2e-user',
    game_id: gameId,
    status: 'user_left',
    rule_version: 3,
    ply: 7,
    move_number: 4,
    user_color: 'black',
    fen_before: CARO_FEN,
    epd_before: CARO_EPD,
    played_uci: 'h7h6',
    played_san: 'h6',
    reason: 'not_in_book',
    theory_moves: THEORY,
    position_games: 1000,
    played_games: 0,
    eval_before: -20,
    eval_after: 70,
    chances_lost: 12,
    classification: 'mistake',
    eval_depth: 18,
    evaluated_at: '2026-12-01T00:00:00.000Z',
    book_tier: 'otb',
    blunder_id: 'op1',
    opening_family: 'Caro-Kann Defense',
    opening_name: 'Caro-Kann Defense: Advance Variation',
    eco: 'B12',
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

const DRILL = {
  id: 'op1',
  game_id: CARO_IDS[0],
  kind: 'opening',
  fen: CARO_FEN,
  move_number: 4,
  played_move: 'h7h6',
  correct_moves: [
    { move: 'e7e6', eval: -20 },
    { move: 'c6c5', eval: -10 },
  ],
  eval_before: -20,
  eval_after: 70,
  eval_swing: 90,
  side_to_move: 'black',
  cycle_number: 0,
  times_correct: 0,
  times_attempted: 0,
  last_drill_failed: false,
  last_drilled_at: null,
  next_drill_at: new Date(Date.now() - 86_400_000).toISOString(),
  created_at: '2026-12-01T00:00:00.000Z',
  deepened_at: '2026-12-01T00:00:00.000Z',
  phase: 'opening',
  drill_data: {
    openingFamily: 'Caro-Kann Defense',
    openingName: 'Caro-Kann Defense: Advance Variation',
    theoryMoves: THEORY,
    positionGames: 1000,
    source: 'book',
    v: 2,
  },
};

async function stub(page: Page, profile: Record<string, unknown> = {}): Promise<RpcRecorder> {
  return stubApp(page, {
    profile: { preferred_time_controls: ['rapid'], ...profile },
    games: GAMES,
    blunders: [DRILL],
    deviations: CARO_IDS.slice(0, 3).map(deviation),
    rpc: {
      'openings.list': () => CARO_IDS.slice(0, 3).map(deviation),
      'blunders.drillsOfKind': (a) => (a.kind === 'opening' ? [DRILL] : []),
    },
  });
}

test('the list is most played first, a card opens its opening, and it can be left out of the plan', async ({ page }) => {
  const rpc = await stub(page);
  await page.goto('/openings');

  await expect(page.getByTestId('openings-heading')).toHaveText('Your openings in rapid');
  const cards = page.getByTestId('opening-card');
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toContainText('Caro-Kann Defense');
  await expect(cards.first()).toContainText('10 games');
  await expect(cards.first()).toContainText('1 to fix');
  // What the opening looks like, and no mastery boxes: mastery is per position.
  await expect(cards.first().locator('cg-board')).toBeVisible();
  await expect(cards.filter({ hasText: 'Vienna Game' })).toContainText('nothing to fix');
  // No tutorial, and nothing is picked for the player.
  await expect(page.getByTestId('openings-tour')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(rpc.callsTo('profile.update').filter((c) => !!(c.args.patch as Record<string, unknown>)?.opening_focus)).toHaveLength(0);

  // The whole card opens the opening: one line, one main button.
  await cards.first().click();
  const detail = page.getByTestId('opening-detail');
  await expect(detail.getByRole('heading')).toContainText('Caro-Kann Defense');
  await expect(detail.getByTestId('opening-summary')).toHaveText('You played it in 10 games. You won 30% of them. 1 move to fix.');
  await expect(detail.getByTestId('drill-opening')).toHaveText('Drill 1');

  await detail.getByTestId('opening-leave-out').click();
  await rpc.waitFor('profile.update', (a) => {
    const f = (a.patch as { opening_focus?: { out: string[] } })?.opening_focus;
    return !!f && f.out.includes('Caro-Kann Defense|b');
  });
  await page.getByTestId('back-link').click();
  await expect(cards.first()).toContainText('Not in your plan');
  await cards.first().click();
  await detail.getByTestId('opening-add-back').click();
  await expect(detail.getByTestId('opening-leave-out')).toHaveText('Leave out of my plan');
  // The browser's Back works too.
  await page.goBack();
  await expect(cards).toHaveCount(4);
});

test("an opening's drill asks for the book move", async ({ page }) => {
  await stub(page);
  await page.goto('/openings');
  await page.getByTestId('opening-card').first().click();
  await page.getByTestId('drill-opening').click();
  await expect(page).toHaveURL(/\/training$/);

  // First opening drill: the one-time tip, the prompt.
  await page.getByTestId('skip-intro').click({ timeout: 10_000 }).catch(() => {});
  await expect(page.getByTestId('opening-drill-tip')).toContainText('any good book move counts');
  await expect(page.getByTestId('drill-your-game')).toHaveText('Find the book move.');
  // No move lists in the panel (review round 2): the intro plays the opening.
  await expect(page.getByTestId('opening-line')).toHaveCount(0);
  await page.getByTestId('opening-drill-tip-ok').click();
  await expect(page.getByTestId('opening-drill-tip')).toHaveCount(0);
});

test('the Vault has no Repertoire tab, and ?tab=repertoire falls back', async ({ page }) => {
  await stub(page);
  await page.goto('/vault?tab=repertoire');
  await expect(page.getByTestId('vault-tab-repertoire')).toHaveCount(0);
  await expect(page.getByTestId('vault-tab-blunders')).toHaveAttribute('aria-selected', 'true');
});
