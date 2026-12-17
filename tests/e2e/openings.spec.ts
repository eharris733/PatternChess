import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// After 1.e4 e5: white plays 2.Qh5 instead of the book's 2.Nf3 / 2.Bc4.
const FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const EPD = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -';

function row(o: Record<string, unknown>) {
  return {
    id: `d-${Math.random().toString(36).slice(2)}`,
    user_id: 'e2e-user',
    game_id: 'g1',
    status: 'user_left',
    rule_version: 2,
    ply: 2,
    move_number: 2,
    user_color: 'white',
    fen_before: FEN,
    epd_before: EPD,
    played_uci: 'd1h5',
    played_san: 'Qh5',
    reason: 'not_in_book',
    theory_moves: [
      { uci: 'g1f3', san: 'Nf3', games: 900, share: 80, moverWinPct: 38, titledShare: 86, tier: 'otb' },
      { uci: 'f1c4', san: 'Bc4', games: 100, share: 9, moverWinPct: 35, titledShare: 14, tier: 'otb' },
    ],
    position_games: 1100,
    played_games: 0,
    played_mover_win_pct: null,
    eval_before: 30,
    eval_after: 60,
    chances_lost: 12,
    classification: 'inaccuracy',
    eval_depth: 18,
    evaluated_at: new Date().toISOString(),
    book_tier: 'otb',
    book_end_ply: null,
    past_book_checked_at: null,
    blunder_id: 'b1',
    opening_family: "King's Pawn Game",
    opening_name: "King's Pawn Game: Wayward Queen Attack",
    eco: 'C20',
    created_at: new Date().toISOString(),
    ...o,
  };
}

const ROWS = [
  row({ game_id: 'g1' }),
  row({ game_id: 'g2', chances_lost: 14 }),
  row({
    game_id: 'g3',
    status: 'opponent_left',
    played_uci: 'a7a5',
    played_san: 'a5',
    move_number: 1,
    classification: null,
    chances_lost: null,
    opening_family: 'Sicilian Defense',
    user_color: 'black',
  }),
  // Past the book: the engine found the mistake and supplies the answer.
  row({
    game_id: 'g4',
    reason: 'past_book',
    ply: 20,
    move_number: 11,
    fen_before: 'r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2QK2R w KQ - 0 11',
    epd_before: 'r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2QK2R w KQ -',
    played_uci: 'e1f1',
    played_san: 'Kf1',
    theory_moves: [{ uci: 'e1g1', san: 'O-O', games: 0, share: 0, moverWinPct: 0, engineBest: true }],
    chances_lost: 18,
    classification: 'mistake',
    opening_family: "Queen's Gambit Declined",
  }),
];

// The King's Pawn exit has an opening drill (b1), one rung up and due.
const DRILL = {
  id: 'b1', game_id: 'g1', kind: 'opening', fen: FEN,
  move_number: 2, played_move: 'd1h5', correct_moves: [{ move: 'g1f3', eval: 30 }],
  eval_before: 30, eval_after: 60, eval_swing: 30, side_to_move: 'white',
  cycle_number: 1, times_correct: 1, times_attempted: 1, last_drill_failed: false,
  last_drilled_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  next_drill_at: new Date(Date.now() - 86_400_000).toISOString(),
  created_at: new Date().toISOString(), phase: 'opening', drill_data: null,
};

/** `state.unanalyzed` is read live, so a test can let sync analysis "finish". */
async function stubAuth(
  page: Page,
  deviations: unknown[],
  opts: { unanalyzed?: number; reportReady?: boolean } = {},
) {
  const state = { unanalyzed: opts.unanalyzed ?? 0 };
  if (opts.reportReady) {
    await page.addInitScript(() => localStorage.setItem('pc:openings-ready:e2e-user', '1'));
  }
  const drills = () => (deviations.length > 0 ? [DRILL] : []);
  await stubApp(page, {
    rpc: {
      'openings.list': () => deviations,
      // Nothing left to walk or score: the scan exits without touching the engine.
      // games.countUnanalyzed is the unanalyzed-games count the report waits on.
      'games.countUnanalyzed': () => state.unanalyzed,
      'blunders.drillsOfKind': (args) => (args.kind === 'opening' ? drills() : []),
      'blunders.byIds': (args) => drills().filter((d) => (args.ids as string[]).includes(d.id)),
    },
  });
  return state;
}

/** Openings without a card (no games with results here) fold under "Other openings". */
async function openOthers(page: Page, count: number) {
  const toggle = page.getByTestId('openings-others-toggle');
  await expect(toggle).toHaveText(`Other openings (${count})`);
  await toggle.click();
}

test('groups recurring theory exits per opening with theory arrows', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pc:openings-tour:e2e-user', 'done'));
  await stubAuth(page, ROWS);
  await page.goto('/openings');
  await expect(page.getByTestId('openings-heading')).toHaveText('Your openings');

  await openOthers(page, 3);
  const sections = page.getByTestId('opening-section');
  await expect(sections).toHaveCount(3);
  // Most costly first; a card opens on a click.
  await expect(sections.first()).toContainText("King's Pawn Game");
  await sections.first().getByRole('button').first().click();
  const card = page.getByTestId('deviation-card');
  await expect(card).toHaveCount(1); // two games, same position + move → one leak
  await expect(card).toContainText('You played 2.Qh5');
  await expect(card).toContainText('in 2 games');
  await expect(card).toContainText('Players rated 2200+ (OTB) play');
  await expect(card).toContainText('Nf380%');
  await expect(card.getByTestId('deviation-reason')).toHaveText('Left the book');
  // The drill's place on the mastery chain, and a way to train just it.
  await expect(card.getByTestId('mastery-dots')).toHaveAttribute('aria-label', '1 of 4 cycles completed');
  await expect(card.getByTestId('train-position')).toBeVisible();
  // Board shows the red played arrow and green theory arrows.
  await expect(card.locator('svg.cg-shapes line, svg.cg-shapes g')).not.toHaveCount(0);

  // A past-book mistake shows the engine's move instead of book stats.
  await sections.filter({ hasText: "Queen's Gambit Declined" }).getByRole('button').first().click();
  const engineCard = page.getByTestId('deviation-card').filter({ hasText: 'Kf1' });
  await expect(engineCard.getByTestId('deviation-reason')).toHaveText('Mistake after theory');
  await expect(engineCard).toContainText('Best');
  await expect(engineCard).toContainText('O-O');
  await expect(page.getByTestId('book-attribution')).toContainText('CC BY-SA 4.0');
});

test("an opening's own card drills its exits", async ({ page }) => {
  // Arrows redrawn on a 0×0 board (the /training layout swap) render as <line x1="NaN">.
  const nanErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('NaN')) nanErrors.push(m.text());
  });
  await stubAuth(page, ROWS);
  await page.goto('/openings');
  await openOthers(page, 3);
  const kingsPawn = page.getByTestId('opening-section').filter({ hasText: "King's Pawn Game" });
  await kingsPawn.getByTestId('drill-opening').click();
  await expect(page).toHaveURL(/\/training$/);
  await expect(page.getByText(/King's Pawn Game · 1 position/)).toBeVisible();
  // Let the opening intro replay (and its arrows) run.
  await page.waitForTimeout(2500);
  expect(nanErrors).toEqual([]);
});

test('empty state points at the dashboard', async ({ page }) => {
  await stubAuth(page, []);
  await page.goto('/openings');
  await expect(page.getByTestId('openings-empty')).toBeVisible();
  await expect(page.getByRole('link', { name: /Go to dashboard/i })).toBeVisible();
});

test('shows the progress checklist only while no opening has data yet', async ({ page }) => {
  await stubAuth(page, [], { unanalyzed: 3 });
  await page.goto('/openings');
  const panel = page.getByTestId('openings-building');
  await expect(panel).toContainText('Building your openings report');
  await expect(panel).toContainText('3 games are waiting to be analyzed');
  await expect(panel).toContainText('Your most-played opening shows up here first');
  // Never a "Paused" that reads like it stopped.
  await expect(page.locator('body')).not.toContainText('Paused');
});

test('shows the first openings while the rest are still being checked', async ({ page }) => {
  const state = await stubAuth(page, ROWS, { unanalyzed: 3 });
  await page.goto('/openings');
  // The openings with data show at once, under a slim banner instead of the checklist.
  await expect(page.getByTestId('openings-others-toggle')).toHaveText('Other openings (3)');
  const banner = page.getByTestId('openings-checking');
  await expect(banner).toContainText('Checking more openings…');
  await expect(banner).toContainText('3 games are waiting to be analyzed.');
  await expect(page.getByTestId('openings-building')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Paused');

  // Sync analysis finishes: the scan completes by itself and the banner goes, no reload.
  state.unanalyzed = 0;
  await expect(banner).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('openings-others-toggle')).toHaveText('Other openings (3)');
});

test('after the first report, new games show a banner instead of hiding it', async ({ page }) => {
  await stubAuth(page, ROWS, { unanalyzed: 2, reportReady: true });
  await page.goto('/openings');
  await expect(page.getByTestId('openings-others-toggle')).toHaveText('Other openings (3)');
  await expect(page.getByTestId('openings-updating')).toContainText(
    '2 new games are waiting to be analyzed before joining this report.',
  );
  await expect(page.getByTestId('openings-building')).toHaveCount(0);
});
