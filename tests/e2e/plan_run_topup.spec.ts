import { expect, test } from '@playwright/test';
import { stubApp } from './helpers/api';

const PAST = new Date(Date.now() - 86_400_000).toISOString();
function op(id: string, fen: string, move: string, san: string, family: string) {
  return {
    id, game_id: null, kind: 'opening', fen, move_number: 2, played_move: 'a2a3',
    correct_moves: [{ move, eval: 30 }], eval_before: 30, eval_after: -60, eval_swing: 90, side_to_move: 'white',
    cycle_number: 0, last_drilled_at: null, next_drill_at: PAST, times_correct: 0, times_attempted: 0,
    last_drill_failed: false, created_at: PAST, phase: 'opening', solution_line: null,
    drill_data: { openingFamily: family, openingName: family, theoryMoves: [{ uci: move, san, games: 900, share: 80, moverWinPct: 40, tier: 'otb' }], positionGames: 1100, source: 'book', v: 2 },
  };
}
const FUTURE = new Date(Date.now() + 3 * 86_400_000).toISOString();
const later = (d: ReturnType<typeof op>) => ({ ...d, next_drill_at: FUTURE, cycle_number: 1, last_drilled_at: PAST, times_attempted: 1, times_correct: 1 });
const DRILLS = [
  op('c1', 'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd2d4', 'd4', 'Caro-Kann Defense'),
  op('c2', 'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd2d4', 'd4', 'Caro-Kann Defense'),
  op('c3', 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2', 'c2c4', 'c4', 'Caro-Kann Defense'),
  later(op('v1', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'g1f3', 'Nf3', 'Vienna Game')),
  later(op('v2', 'rnbqkbnr/pppppp1p/6p1/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd2d4', 'd4', 'Vienna Game')),
  later(op('v3', 'rnbqkbnr/ppppp1pp/5p2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd2d4', 'd4', 'Vienna Game')),
];
const SQ: Record<string, [number, number]> = {};
for (let f = 0; f < 8; f++) for (let r = 1; r <= 8; r++) SQ['abcdefgh'[f] + r] = [f, r];

test('an openings plan run tops up with practice ahead: one session covers the step', async ({ page }) => {
  const blunders: Record<string, unknown>[] = DRILLS.map((d) => ({ ...d }));
  await stubApp(page, {
    profile: { lichess_username: 'tester', commitment_level: 'obsessed', daily_positions_goal: 0, daily_games_goal: 0, autoplay_refutation: false },
    blunders,
    rpc: {
      'blunders.updateAfterDrill': (a) => { const row = blunders.find((b) => b.id === a.id); if (row) Object.assign(row, a.patch ?? {}); return null; },
    },
  });
  await page.goto('/dashboard');
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.history.pushState({ usr: { kindFilter: 'opening', returnTo: '/openings', planRun: true }, key: 'x', idx: 1 }, '', '/training');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
  const banners: string[] = [];
  for (let i = 0; i < 8; i++) {
    const done = page.getByTestId('training-complete');
    const board = page.locator('cg-board');
    await expect(done.or(board)).toBeVisible({ timeout: 15000 });
    if (await done.isVisible()) break;
    await page.keyboard.press('Space'); // skip an intro
    await page.waitForTimeout(400);
    banners.push(await page.getByTestId('training-focus-banner').innerText().catch(() => ''));
    // Try each drill's move until one is accepted.
    for (const x of DRILLS) {
      const [from, to] = [x.correct_moves[0].move.slice(0, 2), x.correct_moves[0].move.slice(2, 4)];
      const box = (await board.boundingBox())!;
      const s = box.width / 8;
      const at = ([f, r]: [number, number]) => [box.x + s * f + s / 2, box.y + s * (8 - r) + s / 2];
      const [x1, y1] = at(SQ[from]); const [x2, y2] = at(SQ[to]);
      await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 6 }); await page.mouse.up();
      await page.waitForTimeout(700);
      if (await page.getByText(/Next \(Space\)|Book move|Great|Good move/).first().isVisible().catch(() => false)) break;
    }
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
  }
  const screen = await page.getByTestId('training-complete').innerText();
  expect(screen).toContain('5 positions trained');
  await expect(page.getByTestId('plan-run-go')).toHaveAttribute('data-step', 'endgames');
  expect(banners.some((b) => /vienna game/i.test(b))).toBe(true);
});
