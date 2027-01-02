import { expect, test, type Page } from '@playwright/test';
import { stubApp, stubRpc, stubSession } from './helpers/api';

// The Lord of the Board (/play/lord-of-the-board): Kaleth's story pathway.
// Challengers play at the player's rating plus their offset; the path is in
// order for everyone; Chapter 2 needs Supporter; Apollyon's deal counts
// lifetime positions solved; a guest may duel Radomir.

const CH1 = ['radomir', 'loche', 'ida-valaris', 'graegan'];
const CH2_TO_IMATRA = ['aeryn', 'lord-brun', 'malluk', 'imogen', 'lady-imatra'];

interface StubOpts {
  beaten?: string[];
  rating?: number | null;
  selfRating?: number | null;
  supporter?: boolean;
  dealAcceptedAt?: string | null;
  solved?: number;
  recordGame?: object;
  /** Gold balance (gold.state). */
  gold?: number;
  /** Seeded training positions (blunder rows). */
  blunders?: Record<string, unknown>[];
}

async function stub(page: Page, o: StubOpts = {}) {
  const beaten = o.beaten ?? [];
  return stubApp(page, {
    profile: { lichess_username: 'tester', daily_games_goal: 1 },
    ...(o.blunders ? { blunders: o.blunders } : {}),
    rpc: {
      'gold.state': () => ({ balance: o.gold ?? 0, rank: 1, paid: [] }),
      'bots.buyAssist': (args) => ({ charged: args.kind === 'hint' ? 15 : 25, balance: (o.gold ?? 0) - (args.kind === 'hint' ? 15 : 25) }),
      'supporters.mine': () =>
        o.supporter ? { status: 'active', current_period_end: '2099-01-01T00:00:00.000Z', cancel_at_period_end: false, early: false, grant_ends_at: null } : null,
      'bots.progress': () => ({
        progress: beaten.map((id) => ({ bot_id: id, wins: 1, losses: 0, draws: 0, beaten_at: new Date().toISOString() })),
        beaten,
        story: {
          rating: o.rating == null ? null : { rating: o.rating, platform: 'lichess', category: 'blitz', siteRating: o.rating },
          selfRating: o.selfRating ?? null,
          dealAcceptedAt: o.dealAcceptedAt ?? null,
          solved: o.solved ?? 0,
        },
      }),
      'bots.setSelfRating': (args) => ({ selfRating: args.rating }),
      'bots.acceptDeal': () => ({ dealAcceptedAt: new Date().toISOString() }),
      'bots.recordGame': () => o.recordGame ?? { gameId: 'g-story-1', firstWin: false, unlocked: null, next: null },
      'games.get': () => null,
    },
  });
}

/** Drag e2-e4 on the (white-oriented) board, then wait for the reply. */
async function playE4(page: Page) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  await page.mouse.move(box.x + sq * 4.5, box.y + sq * 6.5);
  await page.mouse.down();
  await page.mouse.move(box.x + sq * 4.5, box.y + sq * 4.5, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('story-moves')).toContainText(/1\. e4 \S+/, { timeout: 30_000 });
}

test('with no rated games the map asks how strong you are, then every challenger plays relative to it', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-prologue')).toContainText('You’re just an ordinary kid');
  await expect(page.getByTestId('story-rating-picker')).toBeVisible();
  await page.getByTestId('story-rating-1200').click();
  const call = await rec.waitFor('bots.setSelfRating', () => true);
  expect(call.args).toEqual({ rating: 1200 });
});

test('challengers adapt to your rating from games; Apollyon is +600', async ({ page }) => {
  await stub(page, { rating: 1500 });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-rating-picker')).toHaveCount(0);
  await expect(page.getByTestId('story-bot-radomir-elo')).toHaveText('Plays like 1100 (you −400)');
  await expect(page.getByTestId('story-bot-aeryn-elo')).toHaveText('Plays like 1500 (your level)');
  await expect(page.getByTestId('story-bot-apollyon-elo')).toHaveText('Plays like 2100 (you +600)');
  await expect(page.getByTestId('story-bot-radomir')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('story-bot-loche')).toHaveAttribute('data-state', 'locked');
  await expect(page.getByTestId('story-bot-radomir-rewards')).toContainText('Rough Wooden pieces');
  // Each challenger shows its purse before the duel.
  await expect(page.getByTestId('story-purse-radomir')).toHaveText('+100 first win · +10 after');
});

test('Chapter 2 is for Barons: a free player who finished Chapter 1 gets the Baron sheet', async ({ page }) => {
  await stub(page, { rating: 1500, beaten: CH1 });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-bot-graegan')).toHaveAttribute('data-state', 'beaten');
  await expect(page.getByTestId('story-bot-aeryn')).toHaveAttribute('data-state', 'locked');
  await expect(page.getByTestId('story-bot-aeryn')).toContainText('Chapter 2 is for Barons');
  await page.getByTestId('story-bot-aeryn').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/\/play\/lord-of-the-board$/);
});

test('a story under way opens at the next duel; a new one opens on its prologue', async ({ page }) => {
  await stub(page, { rating: 1500, beaten: ['radomir', 'loche'] });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByText('You’re just an ordinary kid')).toHaveCount(0);
  await expect(page.getByTestId('you-are-here')).toBeInViewport({ timeout: 8_000 });
  await expect(page.getByTestId('story-bot-ida-valaris')).toBeInViewport();
  await stub(page, { rating: 1500 });
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.getByText('You’re just an ordinary kid')).toBeInViewport();
});

test('supporters never skip ahead', async ({ page }) => {
  await stub(page, { rating: 1500, supporter: true });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-bot-aeryn')).toHaveAttribute('data-state', 'locked');
  await expect(page.getByTestId('story-bot-aeryn')).toContainText('Beat the Graegan to continue');
  await page.goto('/play/aeryn');
  await expect(page).toHaveURL(/\/play\/lord-of-the-board$/);
});

test('a duel with Radomir: his intro, paid help, resigning records the game at its rating', async ({ page }) => {
  const rec = await stub(page, { rating: 1200 });
  await page.goto('/play/radomir');
  await expect(page.getByTestId('story-intro-text')).toContainText('The town bully');
  await expect(page.getByTestId('story-intro-elo')).toHaveText('Plays like 800 (you −400)');
  await expect(page.getByTestId('story-backdrop')).toHaveAttribute('data-scene', 'village');
  await page.getByTestId('story-start').click();
  await expect(page.getByTestId('story-game')).toBeVisible();
  // Help costs gold: with none, both buttons show their price and say why they're off.
  await expect(page.getByTestId('story-hint')).toContainText('15');
  await expect(page.getByTestId('story-takeback')).toContainText('25');
  await expect(page.getByTestId('story-hint')).toBeDisabled();
  await expect(page.getByTestId('story-assist-reason')).toHaveText('Hints and take-backs cost gold. You have 0 gold.');
  await expect(page.getByTestId('story-status')).toContainText('Your turn · White');
  await playE4(page);
  await page.getByTestId('story-resign').click();
  await expect(page.getByTestId('story-result')).toHaveAttribute('data-result', 'loss');
  const call = await rec.waitFor('bots.recordGame', () => true);
  expect(call.args).toMatchObject({ botId: 'radomir', result: 'loss', botElo: 800, userColor: 'white' });
});

test('a first win shows the story beat, its rewards and the next challenger', async ({ page }) => {
  // The server decides a first win (bots.recordGame); stubbed here on resign to render the popup.
  await stub(page, { rating: 1200, recordGame: { gameId: 'g-story-2', firstWin: true, unlocked: 'loche', next: 'loche', gold: 105 } });
  await page.goto('/play/radomir');
  await page.getByTestId('story-start').click();
  await playE4(page);
  await page.getByTestId('story-resign').click();
  await expect(page.getByTestId('story-defeat')).toContainText('Radomir shoves the board at you');
  await expect(page.getByTestId('bot-gold-paid')).toHaveText('+105 gold for the first win');
  await expect(page.getByTestId('story-rewards-earned')).toContainText('Rough Wooden pieces');
  await expect(page.getByTestId('story-rewards-earned')).toContainText('Rough Wooden board');
  // "Use it now" says where the set is kept (walkthrough P13).
  await expect(page.getByTestId('story-home-story-radomir-rough-wooden')).toHaveCount(0);
  await page.getByTestId('story-use-story-radomir-rough-wooden').click();
  await expect(page.getByTestId('story-home-story-radomir-rough-wooden')).toContainText('Saved in Settings, under Look.');
  await expect(page.getByTestId('story-home-story-radomir-rough-wooden').getByRole('link', { name: 'Open Look' })).toHaveAttribute('href', '/profile#look');
  await expect(page.getByTestId('story-face-next')).toHaveText('Duel Loche');
});

test('Apollyon’s deal: offered after Lady Imatra, then counts lifetime positions', async ({ page }) => {
  const rec = await stub(page, { rating: 1500, supporter: true, beaten: [...CH1, ...CH2_TO_IMATRA] });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-deal')).toBeVisible();
  await page.getByTestId('story-deal-accept').click();
  await rec.waitFor('bots.acceptDeal', () => true);
});

test('an accepted deal shows progress toward 3,000 positions', async ({ page }) => {
  await stub(page, { rating: 1500, supporter: true, beaten: [...CH1, ...CH2_TO_IMATRA], dealAcceptedAt: '2026-12-01T00:00:00.000Z', solved: 1234 });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-deal-progress')).toContainText('Positions solved 1,234 / 3,000');
});

const SEED_FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
function tactic(id: string, kind = 'tactic') {
  return {
    id,
    user_id: 'e2e-user',
    game_id: 'g-1',
    fen: SEED_FEN,
    move_number: 3,
    played_move: 'Nc3',
    correct_moves: [{ uci: 'd2d4', san: 'd4', eval_cp: 30 }],
    eval_before: 30,
    eval_after: -300,
    eval_swing: 330,
    side_to_move: 'white',
    cycle_number: 0,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    last_drilled_at: null,
    next_drill_at: new Date(Date.now() - 1000).toISOString(),
    created_at: new Date().toISOString(),
    phase: 'middlegame',
    kind,
    motifs: [],
    solution_line: null,
    drill_data: null,
  };
}

test('a tactics stop comes before the duel: three of your positions, then Radomir', async ({ page }) => {
  await stub(page, { rating: 1200, blunders: [tactic('t1'), tactic('t2'), tactic('o1', 'opening'), tactic('t3'), tactic('t4')] });
  await page.goto('/play/lord-of-the-board');
  const stop = page.getByTestId('campaign-stop-radomir');
  await expect(stop).toHaveAttribute('data-state', 'open');
  await expect(stop).toContainText('3 positions from your games, then Radomir.');
  await expect(page.getByTestId('story-bot-radomir-stop-first')).toHaveText('Tactics stop first');
  // The duel's link waits for the stop.
  await page.goto('/play/radomir');
  await expect(page).toHaveURL(/\/play\/lord-of-the-board$/);
  await page.getByTestId('campaign-stop-radomir-start').click();
  await expect(page).toHaveURL(/\/training$/);
  await expect(page.getByTestId('training-focus-banner')).toContainText('Tactics stop: Radomir');
  await expect(page.getByTestId('training-focus-banner')).toContainText('Back to the campaign');
});

test('clearing the stop leads straight on to the duel, and it stays cleared', async ({ page }) => {
  // A free queen (g4xh5): solved on the first move.
  const freeQueen = { ...tactic('q1'), fen: '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1', played_move: 'e1d1', correct_moves: [{ move: 'g4h5', eval: 900 }] };
  await stub(page, { rating: 1200, blunders: [freeQueen] });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('campaign-stop-radomir')).toContainText('1 position from your games, then Radomir.');
  await page.getByTestId('campaign-stop-radomir-start').click();
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  await page.mouse.move(box.x + sq * 6.5, box.y + sq * 4.5);
  await page.mouse.down();
  await page.mouse.move(box.x + sq * 7.5, box.y + sq * 3.5, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('drill-solved')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('campaign-to-duel')).toHaveText('Duel Radomir');
  await expect(page.getByTestId('complete-back')).toHaveText('Back to the campaign');
  await page.getByTestId('campaign-to-duel').click();
  await expect(page.getByTestId('story-intro')).toBeVisible();
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('campaign-stop-radomir')).toHaveAttribute('data-state', 'done');
});

test('a stop already done stays done, and the duel opens', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pc:campaign-stops:e2e-user', JSON.stringify(['radomir'])));
  await stub(page, { rating: 1200, blunders: [tactic('t1')] });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('campaign-stop-radomir')).toHaveAttribute('data-state', 'done');
  await expect(page.getByTestId('story-bot-radomir-stop-first')).toHaveCount(0);
  await page.getByTestId('story-bot-radomir').click();
  await expect(page).toHaveURL(/\/play\/radomir$/);
});

test('with no positions yet there is no stop: the duel opens straight away', async ({ page }) => {
  await stub(page, { rating: 1200 });
  await page.goto('/play/lord-of-the-board');
  await expect(page.getByTestId('story-bot-radomir')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('campaign-stop-radomir')).toHaveCount(0);
  await page.getByTestId('story-bot-radomir').click();
  await expect(page).toHaveURL(/\/play\/radomir$/);
});

test('a take-back costs 25 gold: charged on the server, then the moves go back', async ({ page }) => {
  const rec = await stub(page, { rating: 1200, gold: 100 });
  await page.goto('/play/radomir');
  await page.getByTestId('story-start').click();
  await expect(page.getByTestId('story-takeback')).toBeDisabled();
  await playE4(page);
  await expect(page.getByTestId('story-takeback')).toBeEnabled();
  await page.getByTestId('story-takeback').click();
  const call = await rec.waitFor('bots.buyAssist', () => true);
  expect(call.args).toMatchObject({ botId: 'radomir', kind: 'takeBack', ply: 2 });
  await expect(page.getByTestId('story-moves')).not.toContainText('1.');
});

test('a hint costs 15 gold and draws the engine move', async ({ page }) => {
  const rec = await stub(page, { rating: 1200, gold: 20 });
  await page.goto('/play/radomir');
  await page.getByTestId('story-start').click();
  // 20 gold covers a hint, not a take-back: the button says why.
  await expect(page.getByTestId('story-assist-reason')).toHaveText('A take-back costs 25 gold. You have 20 gold.');
  await page.getByTestId('story-hint').click();
  const call = await rec.waitFor('bots.buyAssist', () => true, 30_000);
  expect(call.args).toMatchObject({ botId: 'radomir', kind: 'hint', ply: 0 });
  await expect(page.getByTestId('story-hint')).toContainText('Hint shown', { timeout: 30_000 });
  await expect(page.locator('cg-board svg.cg-shapes g, .cg-shapes g')).not.toHaveCount(0);
});

test.describe('signed out', () => {
  test('a guest picks a strength, duels Radomir, and the rest leads to sign-up', async ({ page }) => {
    await stubSession(page, null);
    const rec = await stubRpc(page);
    await page.goto('/play/lord-of-the-board');
    await expect(page.getByTestId('guest-shell')).toBeVisible();
    await page.getByTestId('story-rating-1200').click();
    await expect(page.getByTestId('story-bot-radomir-elo')).toHaveText('Plays like 800 (you −400)');
    await expect(page.getByTestId('story-bot-loche')).toHaveAttribute('data-state', 'locked');
    await page.getByTestId('story-bot-radomir').click();
    await expect(page).toHaveURL(/\/play\/radomir$/);
    await expect(page.getByTestId('story-intro-elo')).toHaveText('Plays like 800 (you −400)');
    await page.goto('/play/lord-of-the-board');
    await page.getByTestId('story-bot-loche').click();
    await expect(page).toHaveURL(/\/login\?next=%2Fplay%2Flord-of-the-board$/);
    expect(rec.callsTo('bots.setSelfRating')).toHaveLength(0);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the duel fits a phone screen', async ({ page }) => {
    await stub(page, { rating: 1200 });
    await page.goto('/play/radomir');
    await page.getByTestId('story-start').click();
    const board = await page.locator('cg-board').boundingBox();
    const controls = await page.getByTestId('story-controls').boundingBox();
    expect(board!.width).toBeGreaterThan(250);
    expect(controls!.y + controls!.height).toBeLessThanOrEqual(844 + 1);
  });
});

test('Radomir has music: it plays from the duel screen, the button stops it, leaving ends it', async ({ page }) => {
  // Scene music is Web Audio (gapless loops): count the looping sources playing,
  // and note the tracks fetched.
  await page.addInitScript(() => {
    const w = window as any;
    w.__playing = new Set();
    w.__fetched = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: any[]) {
      if (this.loop) w.__playing.add(this);
      return start.apply(this, args as never);
    };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...args: any[]) {
      w.__playing.delete(this);
      return stop.apply(this, args as never);
    };
    const f = window.fetch;
    window.fetch = (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url ?? String(input);
      if (url.includes('/audio/story/')) w.__fetched.push(new URL(url, location.href).pathname);
      return f(input, init);
    };
  });
  const playing = () => page.evaluate(() => (window as any).__playing.size as number);
  await stub(page, { rating: 1500, beaten: ['radomir', 'loche'] });
  await page.goto('/play/lord-of-the-board');
  await page.getByTestId('story-bot-radomir').click();
  // Audio needs a gesture to start: the click above is one.
  await expect.poll(playing, { timeout: 10_000 }).toBe(1);
  expect(await page.evaluate(() => (window as any).__fetched)).toContain('/audio/story/village-v2.mp3');
  await page.getByTestId('story-start').click();
  await page.getByTestId('story-music').click();
  await expect(page.getByTestId('story-music')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(playing, { timeout: 5_000 }).toBe(0);
  await page.getByTestId('story-music').click();
  await expect.poll(playing, { timeout: 10_000 }).toBe(1);
  await page.goBack();
  await expect(page.getByTestId('story-map')).toBeVisible();
  await expect.poll(playing, { timeout: 5_000 }).toBe(0);
  // A scene without a track has no button: the Graegan's night woods, open once Ida is beaten.
  await stub(page, { rating: 1500, beaten: ['radomir', 'loche', 'ida-valaris'] });
  await page.goto('/play/graegan');
  await expect(page.getByTestId('story-intro')).toBeVisible();
  await expect(page.getByTestId('story-music')).toHaveCount(0);
});

test('a board earned in the story can be worn from the profile; the others lead to the story', async ({ page }) => {
  const rec = await stub(page, { rating: 1500, beaten: ['radomir'] });
  await page.goto('/profile#look');
  const later = page.getByTestId('reward-later');
  await page.getByTestId('look-board-toggle').waitFor();
  if (await later.isVisible()) await later.click();
  await page.getByTestId('look-board-toggle').click();
  await page.getByTestId('board-skin-option-rough-wooden').waitFor();
  if (await later.isVisible()) await later.click();
  await expect(page.getByTestId('board-skin-option-chivalric')).toContainText('Beat Aeryn in The Lord of the Board');
  await page.getByTestId('board-skin-option-rough-wooden').click();
  await expect(page.locator('html')).toHaveAttribute('data-board-skin', 'rough-wooden');
  await expect.poll(() => rec.callsTo('profile.update').map((c) => c.args.patch)).toContainEqual({ board_skin: 'rough-wooden' });
  await page.getByTestId('board-skin-option-theme').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-board-skin', /.+/);
  await expect.poll(() => rec.callsTo('profile.update').map((c) => c.args.patch)).toContainEqual({ board_skin: null });
  await page.getByTestId('board-skin-option-chivalric').click();
  await expect(page).toHaveURL(/\/play\/lord-of-the-board$/);
});
