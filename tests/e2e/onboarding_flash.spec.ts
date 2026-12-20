import { expect, test, type Page } from '@playwright/test';
import { stubApp } from './helpers/api';

// The onboarding scan board: while games import, it flashes positions from
// the player's own fetched games; each blunder the analysis finds holds the
// board and drops into the strip below.

const USER = { id: 'scan-user', email: 'scan@example.com', name: 'Scan' };
const PROFILE = {
  id: USER.id,
  display_name: 'Scan',
  lichess_username: null,
  chesscom_username: 'scan-test',
  preferred_rated_only: false,
  preferred_time_controls: [],
  last_synced_lichess_at: null,
  last_synced_chesscom_at: null,
  created_at: new Date().toISOString(),
  onboarding_answers: { v: 1, focus: ['blunders'] },
};

// A real 30-ply game, so the board has positions past the opening to flash.
const MOVES =
  '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 ' +
  '11. c4 c6 12. cxb5 axb5 13. Nc3 Bb7 14. Bg5 b4 15. Nb1 h6 1-0';

async function stubChessCom(page: Page) {
  await page.addInitScript((moves: string) => {
    const archive = 'https://api.chess.com/pub/player/scan-test/games/2026/11';
    const base = Date.UTC(2026, 10, 15) / 1000;
    const games = Array.from({ length: 4 }, (_, i) => ({
      url: `https://www.chess.com/game/live/${base + i}`,
      pgn: `[Event "Live Chess"]\n[White "scan-test"]\n[Black "them"]\n[Result "1-0"]\n\n${moves}`,
      time_control: '600',
      rated: true,
      end_time: base + i,
      white: { username: 'scan-test', result: 'win' },
      black: { username: 'them', result: 'resigned' },
    }));
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const origFetch = window.fetch.bind(window);
    window.fetch = (input: any, init?: any) => {
      const url: string = typeof input === 'string' ? input : input?.url ?? '';
      if (url.endsWith('/games/archives') && url.includes('api.chess.com')) {
        return Promise.resolve(json({ archives: [archive, archive.replace('2026/11', '2026/10')] }));
      }
      if (url === archive) return Promise.resolve(json({ games }));
      // The second month never arrives, so the import stays on screen.
      if (url.includes('api.chess.com')) return new Promise<Response>(() => {});
      return origFetch(input, init);
    };
  }, MOVES);
}

async function feed(page: Page) {
  return page.evaluate(async () => {
    const url =
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => n.includes('/src/state/scanFeedStore.ts')) ?? '/src/state/scanFeedStore.ts';
    const mod = await import(/* @vite-ignore */ url);
    mod.scanFeed.addBlunders([
      {
        key: 'k1',
        fen: '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 23',
        playedMove: 'e1d1',
        bestMove: 'g4h5',
        moveNumber: 23,
        swing: 31,
        side: 'white',
      },
    ]);
  });
}

test('the import flashes positions from your games, and a found blunder holds the board', async ({ page }) => {
  await stubChessCom(page);
  await stubApp(page, { user: USER, profile: PROFILE, gameCount: 0 });
  await page.goto('/dashboard');

  const scan = page.getByTestId('scan-board');
  await expect(scan).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('scan-caption')).toHaveText('Scanning your games');

  // The board ticks: its pieces change between samples.
  const pieces = () => scan.locator('cg-board piece').evaluateAll((els) => els.map((e) => e.getAttribute('style')).join('|'));
  const first = await pieces();
  await expect.poll(pieces, { timeout: 5_000 }).not.toBe(first);

  await feed(page);
  await expect(page.getByTestId('scan-caption')).toHaveText('Blunder found · move 23 · −31%');
  await expect(page.getByTestId('scan-strip').locator('li')).toHaveCount(1);
  // Then it goes back to scanning.
  await expect(page.getByTestId('scan-caption')).toHaveText('Scanning your games', { timeout: 5_000 });
});
