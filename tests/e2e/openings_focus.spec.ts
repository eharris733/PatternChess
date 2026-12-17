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

test('first visit: the four most-played openings, the tips, Working on and Leave out of plan', async ({ page }) => {
  const rpc = await stub(page);
  await page.goto('/openings');

  await expect(page.getByTestId('openings-heading')).toHaveText('Your openings in rapid');
  const cards = page.getByTestId('opening-focus-card');
  await expect(cards).toHaveCount(4);
  const caro = cards.filter({ hasText: 'Caro-Kann Defense' });
  await expect(cards.first()).toContainText('Caro-Kann Defense');
  await expect(caro).toContainText('10 games');
  await expect(caro.getByTestId('opening-score')).toHaveText('35%');
  await expect(caro.getByTestId('opening-recent')).toHaveAttribute('data-results', 'LLWLDLWLLW');
  await expect(caro.getByTestId('opening-exits')).toContainText(/Left theory 3 times · about \+\d+ Elo/);
  await expect(cards.filter({ hasText: 'Vienna Game' }).getByTestId('opening-score')).toHaveText('75%');
  await expect(cards.filter({ hasText: 'Vienna Game' }).getByTestId('opening-exits')).toHaveText('No costly exits');
  // The fifth opening folds under "Other openings".
  await expect(page.getByTestId('openings-others-toggle')).toHaveCount(0);

  // Never chosen: the lowest-scoring of the four starts as Working on, and is saved.
  const first = await rpc.waitFor('profile.update', (a) => !!(a.patch as Record<string, unknown>)?.opening_focus);
  expect((first.args.patch as Record<string, unknown>).opening_focus).toEqual({ working: ['Caro-Kann Defense|b'], out: [] });
  await expect(caro).toHaveAttribute('data-state', 'working');
  await expect(page.getByTestId('openings-working-count')).toHaveText('1 working on');

  // Three tips, once.
  const tip = page.getByTestId('openings-tour');
  await expect(tip).toContainText('1 / 3');
  await expect(tip).toContainText(/These are the four openings you play most in rapid\. Fix all your leaks and you could gain up to \+\d+ Elo\./);
  await tip.getByTestId('openings-tour-next').click();
  await expect(tip).toContainText('This is how much you score with each one.');
  await tip.getByTestId('openings-tour-next').click();
  await expect(tip).toContainText('Pick what you');
  await expect(tip.getByTestId('openings-tour-next')).toHaveText('Got it');
  await tip.getByTestId('openings-tour-next').click();
  await expect(tip).toHaveCount(0);

  // Work on a second opening.
  const vienna = cards.filter({ hasText: 'Vienna Game' });
  await vienna.getByTestId('opening-working').click();
  await expect(vienna).toHaveAttribute('data-state', 'working');
  await expect(page.getByTestId('openings-working-count')).toHaveText('2 working on');
  await rpc.waitFor('profile.update', (a) => {
    const f = (a.patch as { opening_focus?: { working: string[] } })?.opening_focus;
    return !!f && f.working.includes('Vienna Game|w') && f.working.includes('Caro-Kann Defense|b');
  });

  // Leave one out of the plan, then add it back.
  const sicilian = cards.filter({ hasText: 'Sicilian Defense' });
  await sicilian.getByTestId('opening-leave-out').click();
  await expect(sicilian).toContainText('Not in your plan');
  await rpc.waitFor('profile.update', (a) => {
    const f = (a.patch as { opening_focus?: { out: string[] } })?.opening_focus;
    return !!f && f.out.includes('Sicilian Defense|b');
  });
  await sicilian.getByTestId('opening-add-back').click();
  await expect(sicilian).toHaveAttribute('data-state', 'in');

  // The tips don't come back.
  await page.reload();
  await expect(page.getByTestId('opening-focus-card')).toHaveCount(4);
  await expect(page.getByTestId('openings-tour')).toHaveCount(0);
});

test('Start drills the first opening being worked on, with the opening drill panel', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pc:openings-tour:e2e-user', 'done');
  });
  await stub(page, { opening_focus: { working: ['Caro-Kann Defense|b'], out: [] } });
  await page.goto('/openings');
  await page.getByTestId('openings-start').click();
  await expect(page).toHaveURL(/\/training$/);

  // First opening drill: the one-time tip, the prompt with the game count.
  await page.getByTestId('skip-intro').click({ timeout: 10_000 }).catch(() => {});
  await expect(page.getByTestId('opening-drill-tip')).toContainText('any good book move counts');
  await expect(page.getByTestId('drill-your-game')).toContainText('In 3 games you played 4…h6 here. Find the move strong players play.');
  await expect(page.getByTestId('opening-line')).toContainText('3…Bf5');
  // A move in the list shows its position; "Back to the position" returns.
  await page.getByTestId('opening-line').getByRole('button', { name: '1.e4' }).click();
  await expect(page.getByTestId('opening-line-back')).toBeVisible();
  await page.getByTestId('opening-line-back').click();
  await expect(page.getByTestId('opening-line-back')).toHaveCount(0);
  await page.getByTestId('opening-drill-tip-ok').click();
  await expect(page.getByTestId('opening-drill-tip')).toHaveCount(0);
});

test('the Vault has no Repertoire tab, and ?tab=repertoire falls back', async ({ page }) => {
  await stub(page);
  await page.goto('/vault?tab=repertoire');
  await expect(page.getByTestId('vault-tab-repertoire')).toHaveCount(0);
  await expect(page.getByTestId('vault-tab-blunders')).toHaveAttribute('aria-selected', 'true');
});
