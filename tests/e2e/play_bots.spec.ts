import { expect, test, type Page } from '@playwright/test';
import { stubApp, stubRpc, stubSession } from './helpers/api';

// The Checkham City ladder (/play/checkham-city, from the /play hub): free players have the first two villains open and
// the rest locked behind the one before; a game runs against the real Maia
// net in the browser and is recorded through bots.recordGame. Signed out, a
// guest plays the first two and the result popup asks them to sign up.

/** Drag e2-e4 on the (white-oriented) board, then wait for Maia's reply. */
async function playE4(page: Page) {
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  await page.mouse.move(box.x + sq * 4.5, box.y + sq * 6.5); // e2
  await page.mouse.down();
  await page.mouse.move(box.x + sq * 4.5, box.y + sq * 4.5, { steps: 6 }); // e4
  await page.mouse.up();
  // The net loads and answers: two half-moves in the list.
  await expect(page.getByTestId('bot-moves')).toContainText(/1\. e4 \S+/, { timeout: 30_000 });
}

async function stub(page: Page, beaten: string[] = [], firstWin = false, paid: { gold?: number; repeatPaid?: boolean | null } = {}) {
  return stubApp(page, {
    profile: { lichess_username: 'tester', daily_games_goal: 1 },
    rpc: {
      'supporters.mine': () => null,
      'bots.progress': () => ({
        progress: beaten.map((id) => ({ bot_id: id, wins: 1, losses: 0, draws: 0, beaten_at: new Date().toISOString() })),
        beaten,
        story: { rating: null, selfRating: null, dealAcceptedAt: null, solved: 0 },
      }),
      'bots.recordGame': (args) => {
        if (firstWin) beaten.push(args.botId as string);
        return { gameId: 'g-bot-1', firstWin, unlocked: null, ...paid };
      },
      'games.get': () => null,
    },
  });
}

test('free players have the first two villains open; a locked one opens the supporter sheet', async ({ page }) => {
  await stub(page);
  await page.goto('/play/checkham-city');
  await expect(page.locator('[data-testid^="clue-"][data-found="true"]')).toHaveCount(0);
  await expect(page.getByTestId('bot-pawnguin')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('bot-poisoned-pawn')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('bot-en-purrsant')).toHaveAttribute('data-state', 'locked');
  await expect(page.getByTestId('bot-en-purrsant')).toContainText('Beat Poisoned Pawn to unlock');
  // Every villain shows its purse before you play.
  await expect(page.getByTestId('bot-purse-pawnguin')).toHaveText('+100 first win · +10 after');
  await expect(page.getByTestId('bot-purse-en-purrsant')).toBeVisible();
  await page.getByTestId('bot-clown-with-the-crown').click();
  await expect(page).toHaveURL(/\/play\/checkham-city$/);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('beating a villain opens the next one', async ({ page }) => {
  await stub(page, ['pawnguin', 'poisoned-pawn']);
  await page.goto('/play/checkham-city');
  await expect(page.getByTestId('bot-pawnguin')).toHaveAttribute('data-state', 'beaten');
  await expect(page.getByTestId('bot-en-purrsant')).toHaveAttribute('data-state', 'open');
  await expect(page.getByTestId('bot-rookler')).toHaveAttribute('data-state', 'locked');
});

/** How far a stop's middle is from the middle of the window. */
async function offCentre(page: Page, testId: string): Promise<number> {
  const box = (await page.getByTestId(testId).boundingBox())!;
  return Math.abs(box.y + box.height / 2 - page.viewportSize()!.height / 2);
}

test('opening the city takes you down to the villain you are facing, and shows the clues so far', async ({ page }) => {
  await stub(page, ['pawnguin', 'poisoned-pawn', 'en-purrsant', 'rookler']);
  await page.goto('/play');
  await page.getByTestId('pathway-checkham-city').click();
  await expect(page.locator('[data-testid^="clue-"][data-found="true"]')).toHaveCount(4);
  await expect.poll(() => offCentre(page, 'bot-two-knights'), { timeout: 8_000 }).toBeLessThan(160);
  await expect(page.getByTestId('you-are-here')).toBeInViewport();
  // The game's own screen opens at its top.
  await page.getByTestId('bot-two-knights').click();
  await expect(page.getByRole('heading', { name: 'Two Knights' })).toBeInViewport();
  await expect(page.getByTestId('back-link')).toBeInViewport();
});

test('a scroll of your own stops the ride down', async ({ page }) => {
  await stub(page, ['pawnguin', 'poisoned-pawn', 'en-purrsant', 'rookler']);
  await page.goto('/play/checkham-city');
  await expect(page.getByTestId('bot-two-knights')).toBeAttached();
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('play-hero')).toBeInViewport();
});

test('back from a first win: the case is closed, the clue is found and the next villain is up', async ({ page }) => {
  // The result itself is stubbed: the server says this game was the first win.
  await stub(page, ['pawnguin', 'poisoned-pawn'], true);
  await page.goto('/play/en-purrsant');
  await page.getByTestId('bot-start').click();
  await playE4(page);
  await page.getByTestId('bot-resign').click();
  await expect(page.getByTestId('bot-defeat')).toBeVisible();
  await page.getByTestId('bot-to-city').click();
  await expect(page.getByTestId('clue-found')).toContainText('Found: riddle on the glass');
  await expect(page.getByTestId('clue-found')).toContainText('She leaves a riddle scratched into the glass.');
  await expect(page.getByTestId('bot-en-purrsant')).toHaveAttribute('data-state', 'beaten');
  await expect.poll(() => offCentre(page, 'bot-rookler'), { timeout: 8_000 }).toBeLessThan(160);
  await page.getByRole('button', { name: 'Got it' }).click();
  // A reload is just the map again.
  await page.reload();
  await expect(page.getByTestId('bot-rookler')).toBeVisible();
  await expect(page.getByTestId('clue-found')).toHaveCount(0);
});

test('a game against Pawnguin: Maia replies, resigning records the loss', async ({ page }) => {
  const rec = await stub(page);
  await page.goto('/play/pawnguin');
  await expect(page.getByTestId('bot-intro-text')).toContainText('Pawnguin');
  await expect(page.getByTestId('bot-first-win')).toHaveText('+100 gold for your first win');
  await page.getByTestId('bot-start').click();
  await playE4(page);
  await page.getByTestId('bot-resign').click();
  // The result is a popup over the board.
  await expect(page.getByTestId('bot-result-popup')).toBeVisible();
  await expect(page.getByTestId('bot-result')).toHaveAttribute('data-result', 'loss');
  await expect(page.getByTestId('bot-result').getByTestId('bot-first-win')).toHaveText('Beat Pawnguin for +100 gold');
  const call = await rec.waitFor('bots.recordGame', () => true);
  expect(call.args).toMatchObject({ botId: 'pawnguin', userColor: 'white', result: 'loss' });
  expect(String(call.args.moves)).toContain('1. e4');
  await expect(page.getByTestId('bot-review')).toHaveAttribute('href', '/review/g-bot-1');
});

test('the result says what a game paid: a rematch pays 10, until five a day are paid', async ({ page }) => {
  await stub(page, ['pawnguin'], false, { gold: 10, repeatPaid: true });
  await page.goto('/play/pawnguin');
  await page.getByTestId('bot-start').click();
  await playE4(page);
  await page.getByTestId('bot-resign').click();
  await expect(page.getByTestId('bot-gold-paid')).toHaveText('+10 gold for the rematch');
});

test("a rematch past today's five paid ones says so", async ({ page }) => {
  await stub(page, ['pawnguin'], false, { gold: 0, repeatPaid: false });
  await page.goto('/play/pawnguin');
  await page.getByTestId('bot-start').click();
  await playE4(page);
  await page.getByTestId('bot-resign').click();
  await expect(page.getByTestId('bot-gold-paid')).toHaveText("Today's 5 paid rematches are done");
});

test('a premove made while the villain thinks plays when its reply lands', async ({ page }) => {
  await stub(page);
  await page.goto('/play/pawnguin');
  await page.getByTestId('bot-start').click();
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const drag = async (fromFile: number, fromRow: number, toFile: number, toRow: number) => {
    await page.mouse.move(box.x + sq * (fromFile + 0.5), box.y + sq * (fromRow + 0.5));
    await page.mouse.down();
    await page.mouse.move(box.x + sq * (toFile + 0.5), box.y + sq * (toRow + 0.5), { steps: 6 });
    await page.mouse.up();
  };
  await drag(4, 6, 4, 4); // e2-e4
  await expect(page.getByTestId('bot-thinking')).toBeVisible();
  await drag(3, 6, 3, 4); // d2-d4, queued while Pawnguin thinks
  await expect(page.locator('square.current-premove')).toHaveCount(2);
  // The class alone isn't enough: the squares must actually be painted.
  const painted = await page.locator('square.current-premove').evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return s.backgroundImage !== 'none' || s.backgroundColor !== 'rgba(0, 0, 0, 0)';
    }),
  );
  expect(painted).toEqual([true, true]);
  await expect(page.getByTestId('bot-moves')).toContainText(/2\. d4/, { timeout: 30_000 });
  await expect(page.locator('square.current-premove')).toHaveCount(0);
});

for (const how of ['right-click', 'click an empty square'] as const) test(`a premove cancelled by ${how} never plays`, async ({ page }) => {
  await stub(page);
  await page.goto('/play/pawnguin');
  await page.getByTestId('bot-start').click();
  const board = page.locator('cg-board');
  await board.scrollIntoViewIfNeeded();
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const drag = async (fromFile: number, fromRow: number, toFile: number, toRow: number) => {
    await page.mouse.move(box.x + sq * (fromFile + 0.5), box.y + sq * (fromRow + 0.5));
    await page.mouse.down();
    await page.mouse.move(box.x + sq * (toFile + 0.5), box.y + sq * (toRow + 0.5), { steps: 6 });
    await page.mouse.up();
  };
  await drag(4, 6, 4, 4); // e2-e4
  await drag(3, 6, 3, 4); // d2-d4 premove
  await expect(page.locator('square.current-premove')).toHaveCount(2);
  // On the board itself, as on Lichess: right-click, or a click on an empty square.
  await page.mouse.click(box.x + sq * 0.5, box.y + sq * 3.5, how === 'right-click' ? { button: 'right' } : {});
  await expect(page.locator('square.current-premove')).toHaveCount(0);
  await expect(page.getByTestId('bot-moves')).toContainText(/1\. e4 \S+/, { timeout: 30_000 });
  await expect(page.locator('square.premove-dest, square.current-premove')).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(page.getByTestId('bot-moves')).not.toContainText('2.');
});

test('the result popup closes to the final board and comes back', async ({ page }) => {
  await stub(page);
  await page.goto('/play/pawnguin');
  await page.getByTestId('bot-start').click();
  await page.getByTestId('bot-resign').click();
  await expect(page.getByTestId('bot-result-popup')).toBeVisible();
  await page.getByTestId('bot-see-board').click();
  await expect(page.getByTestId('bot-result-popup')).toHaveCount(0);
  await page.getByTestId('bot-show-result').click();
  await expect(page.getByTestId('bot-result-popup')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('bot-result-popup')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the villain, the board and the controls fit without scrolling', async ({ page }) => {
    await stub(page);
    await page.goto('/play/pawnguin');
    await page.getByTestId('bot-start').click();
    for (const id of ['bot-speech', 'bot-controls']) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${id} is below the fold`).toBeLessThanOrEqual(844);
    }
    const board = (await page.locator('cg-board').boundingBox())!;
    expect(board.y + board.height).toBeLessThanOrEqual(844);
    await page.getByTestId('bot-resign').click();
    const card = (await page.getByTestId('bot-result').boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(844);
  });
});

test.describe('signed out', () => {
  async function guest(page: Page) {
    await stubSession(page, null);
    return stubRpc(page);
  }

  test('a guest has the first two villains; the rest lead to sign-up', async ({ page }) => {
    await guest(page);
    await page.goto('/play/checkham-city');
    await expect(page.getByTestId('guest-shell')).toBeVisible();
    await expect(page.locator('[data-testid^="clue-"][data-found="true"]')).toHaveCount(0);
    await expect(page.getByTestId('bot-pawnguin')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('bot-poisoned-pawn')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('bot-en-purrsant')).toHaveAttribute('data-state', 'locked');
    await expect(page.getByTestId('bot-en-purrsant')).toContainText('Sign up to unlock');
    await page.getByTestId('bot-en-purrsant').click();
    await expect(page).toHaveURL(/\/login\?next=%2Fplay%2Fcheckham-city$/);
  });

  test('a locked villain link sends a guest back to the ladder', async ({ page }) => {
    await guest(page);
    await page.goto('/play/en-purrsant');
    await expect(page).toHaveURL(/\/play\/checkham-city$/);
    await expect(page.getByTestId('play-ladder')).toBeVisible();
  });

  test('a guest plays Pawnguin; nothing is recorded and the popup asks them to sign up', async ({ page }) => {
    const rec = await guest(page);
    await page.goto('/play/pawnguin');
    await expect(page.getByTestId('bot-intro-text')).toContainText('Pawnguin');
    await page.getByTestId('bot-start').click();
    await playE4(page);
    await page.getByTestId('bot-resign').click();
    await expect(page.getByTestId('bot-result')).toHaveAttribute('data-result', 'loss');
    await expect(page.getByTestId('bot-guest-cta')).toContainText(
      'Sign up to save this game, find its blunders and unlock the next villain',
    );
    await expect(page.getByTestId('bot-guest-signup')).toHaveAttribute('href', '/login?next=%2Fplay%2Fcheckham-city');
    await expect(page.getByTestId('bot-review')).toHaveCount(0);
    expect(rec.callsTo('bots.recordGame')).toHaveLength(0);
    expect(rec.callsTo('bots.progress')).toHaveLength(0);
  });
});

test('/play is a hub of both pathways', async ({ page }) => {
  await stub(page, ['pawnguin']);
  await page.goto('/play');
  await expect(page.getByTestId('pathway-checkham-city-progress')).toHaveAttribute('aria-label', '1 of 8 beaten');
  await expect(page.getByTestId('pathway-checkham-city-says')).toContainText('Poisoned Pawn');
  await expect(page.getByTestId('pathway-checkham-city')).toContainText('Enter');
  await expect(page.getByTestId('pathway-lord-of-the-board-progress')).toHaveAttribute('aria-label', '0 of 10 beaten');
  await expect(page.getByTestId('pathway-lord-of-the-board-says')).toContainText('Radomir');
  await page.getByTestId('pathway-checkham-city').click();
  await expect(page).toHaveURL(/\/play\/checkham-city$/);
  await expect(page.getByTestId('play-ladder')).toBeVisible();
});

