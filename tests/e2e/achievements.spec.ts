import { expect, test, type Page } from '@playwright/test';
import { rpcError, stubApp, type RpcHandlers } from './helpers/api';

// New "Discovery" achievements: endgame rescues (/endgames) and using a
// training-picker focus (opening/motif/phase/situation) at least once.

function makeProfile(usedTrainingFilter: boolean, extra: Record<string, unknown> = {}) {
  return {
    id: 'e2e-user',
    display_name: 'E2E User',
    avatar_url: null,
    lichess_username: 'tester',
    chesscom_username: null,
    preferred_rated_only: false,
    preferred_time_controls: [],
    last_synced_lichess_at: null,
    last_synced_chesscom_at: null,
    created_at: new Date().toISOString(),
    current_streak_days: 0,
    longest_streak_days: 0,
    last_drill_local_date: null,
    timezone: null,
    board_theme: 'default',
    show_engine_evals: false,
    reveal_before_solve: false,
    autoplay_refutation: true,
    used_training_filter: usedTrainingFilter,
    sounds_enabled: true,
    leaderboard_opt_out: false,
    followed_instagram: false,
    followed_tiktok: false,
    followed_youtube: false,
    shares_count: 0,
    opening_reviews_opened: 0,
    learn_chapters_done: [],
    flair: null,
    ...extra,
  };
}

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const STARTPOS = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const KQK_WIN = '7k/8/5K2/6Q1/8/8/8/8 w - - 0 60';

function makeTacticBlunder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    game_id: 'g1',
    fen: STARTPOS,
    move_number: 1,
    played_move: 'f2f3',
    correct_moves: [{ move: 'd2d4', eval: 30 }],
    eval_before: 20,
    eval_after: 150,
    eval_swing: 17,
    side_to_move: 'white',
    cycle_number: 0,
    last_drilled_at: null,
    next_drill_at: PAST,
    times_correct: 0,
    times_attempted: 0,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'opening',
    ...overrides,
  };
}

function makeScenario(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    user_id: 'e2e-user',
    game_id: 'g1',
    blunder_id: 'b1',
    start_fen: KQK_WIN,
    user_color: 'white',
    deserved_result: 'win',
    actual_result: 'loss',
    status: 'passed',
    attempts: 1,
    last_played_at: PAST,
    created_at: PAST,
    ...overrides,
  };
}

const GAME = {
  id: 'g1',
  platform: 'lichess',
  username: 'tester',
  opponent: 'rival',
  pgn: '',
  time_control: '600',
  rated: false,
  result: null,
  played_at: PAST,
  created_at: PAST,
  analyzed_at: PAST,
  eco: null,
  opening_name: null,
  user_color: 'white',
  user_rating: null,
  opponent_rating: null,
  clock_per_ply: null,
  total_plies: 2,
  parsed_metadata_at: null,
};

async function stubAuth(
  page: Page,
  opts: {
    usedTrainingFilter: boolean;
    blunders: Record<string, unknown>[];
    scenarios: Record<string, unknown>[];
    profile?: Record<string, unknown>;
    rpc?: RpcHandlers;
  },
) {
  // The profile stub is stateful (profile.update patches it) and lives in the
  // test process, so a pick survives page.goto() reloads.
  await stubApp(page, {
    profile: makeProfile(opts.usedTrainingFilter, opts.profile),
    blunders: opts.blunders,
    endgameScenarios: opts.scenarios,
    games: [GAME],
    gameCount: 3,
    rpc: opts.rpc,
  });
  // No real sync this load (it would fetch the real Lichess "tester"; a first
  // import shows /training's scan screen instead of the picker).
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
}

test('the Discovery category lists endgame and focused-training milestones', async ({ page }) => {
  await stubAuth(page, { usedTrainingFilter: false, blunders: [], scenarios: [] });
  await page.goto('/achievements');

  // Scoped: the flair picker on the same page reuses some titles.
  const section = page.getByTestId('achievements-section');
  await expect(section.getByRole('heading', { name: 'Discovery' })).toBeVisible();
  await expect(section.getByText('First Rescue')).toBeVisible();
  await expect(section.getByText('Endgame Medic')).toBeVisible();
  await expect(section.getByText('Point Guard')).toBeVisible();
  await expect(section.getByText('Focused Training')).toBeVisible();
  await expect(section.getByTestId('achievement-invite-1')).toBeVisible();
});

test('a rescued endgame scenario earns First Rescue', async ({ page }) => {
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [],
    scenarios: [makeScenario({ status: 'passed' })],
  });
  await page.goto('/achievements');

  await expect(page.getByTestId('achievement-endgame-rescue-1').getByText('Unlocked')).toBeVisible();
  // Still short of the 5-rescue tier.
  await expect(page.getByTestId('achievement-endgame-rescue-5').getByText('1/5')).toBeVisible();
});

test('picking a training filter earns Focused Training on the next visit', async ({ page }) => {
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [makeTacticBlunder()],
    scenarios: [],
  });
  await page.goto('/training');
  // Blunders opens on today's queue; the filters sit in the ⋯ menu.
  await page.getByTestId('drill-menu').click();
  await page.getByRole('menuitem', { name: 'Filter blunder type' }).click();
  await page.getByRole('button', { name: 'Opening', exact: true }).click();
  await expect(page.getByText('White to play')).toBeVisible();

  await page.goto('/achievements');
  await expect(
    page.getByTestId('achievement-filtered-training-1').getByText('Unlocked'),
  ).toBeVisible();
});

test('the Openings category tracks reviews and opening drills; Courses counts lessons and study chapters', async ({ page }) => {
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [makeTacticBlunder({ kind: 'opening', times_correct: 1, times_attempted: 1 })],
    scenarios: [],
    profile: { opening_reviews_opened: 1, learn_chapters_done: ['italian/ch1'] },
    rpc: {
      'profile.trainingTotals': () => ({ minutes: 125, activeDays: 4 }),
      'courses.progress': () => ({
        focus: null,
        days: [{ course_slug: 'caro-kann-foundations', day: 1, local_date: '2026-12-01', completed_at: PAST }],
      }),
    },
  });
  await page.goto('/achievements');

  await expect(page.getByTestId('achievements-section').getByRole('heading', { name: 'Openings' })).toBeVisible();
  await expect(page.getByTestId('achievement-opening-review-1').getByText('Unlocked')).toBeVisible();
  await expect(page.getByTestId('achievement-opening-drill-1').getByText('Unlocked')).toBeVisible();
  // The old Learn achievements live under Courses: a finished course day plus a study chapter = 2 lessons.
  await expect(page.getByTestId('achievements-section').getByRole('heading', { name: 'Courses' })).toBeVisible();
  await expect(page.getByTestId('achievement-learn-chapter-1').getByText('Unlocked')).toBeVisible();
  await expect(page.getByTestId('achievement-learn-chapter-10').getByText('2/10')).toBeVisible();
  await expect(page.getByTestId('achievement-opening-review-10').getByText('1/10')).toBeVisible();
  // Time put in comes from profile.trainingTotals, shown with its unit.
  await expect(page.getByTestId('achievement-time-10h').getByText('2h 5m/10h')).toBeVisible();
  await expect(page.getByTestId('achievement-active-days-30').getByText('4/30')).toBeVisible();
});

test('an owned flair can be picked on the profile and shows on leaderboards', async ({ page }) => {
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [],
    scenarios: [],
    profile: { longest_streak_days: 7 },
    rpc: {
      'profile.trainingTotals': () => ({ minutes: 0, activeDays: 0 }),
      // Flair titles are bought with gold (2026-12-30): this player owns Regular.
      'cosmetics.owned': () => ({ owned: ['flair:regular'] }),
      'leaderboard.get': () => ({
        metric: 'solved',
        window: 'all',
        since: null,
        rows: [{ rank: 1, label: 'rival', value: 40, isMe: false, flair: 'grinder' }],
        me: null,
      }),
    },
  });
  await page.goto('/profile');

  // The picker lives in a modal opened from the header badge / chip.
  await expect(page.getByTestId('flair-picker')).toHaveCount(0);
  await page.getByTestId('flair-open').click();
  const picker = page.getByTestId('flair-picker');
  await expect(picker).toBeVisible();
  // Grinder is for sale: its price shows instead of a lock.
  await expect(picker.getByTestId('flair-option-grinder')).toHaveAttribute('data-for-sale', 'true');
  await expect(picker.getByTestId('flair-price-grinder')).toContainText('1,000');
  // Baron flair is locked for a free player, and leads to checkout.
  await picker.getByTestId('flair-option-patron').click();
  const sheet = page.getByTestId('supporter-unlock');
  await expect(sheet).toContainText('Baron flair');
  // The sheet's gold name row wears the flair that was tapped.
  await expect(sheet.getByTestId('baron-row-flair')).toBeVisible();
  // Never a modal on a modal (audit 4.12): the picker hides under the sheet, and comes back.
  await expect(picker).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(picker).toBeVisible();
  await picker.getByTestId('flair-option-regular').click();
  await expect(picker.getByTestId('flair-option-regular')).toHaveAttribute('aria-pressed', 'true');
  // Header badge after the PATCH round-trip.
  await expect(page.locator('header').getByTestId('flair-badge')).toHaveText(/Regular/);

  await page.goto('/leaderboards');
  await expect(page.getByTestId('flair-badge').filter({ hasText: 'Marathoner' })).toBeVisible();
});

test('a leaderboard that fails to load offers Try again, which loads it', async ({ page }) => {
  let calls = 0;
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [],
    scenarios: [],
    rpc: {
      'profile.trainingTotals': () => ({ minutes: 0, activeDays: 0 }),
      // The board's first load and its two retries fail (a busy D1 answers 500).
      // It opens on this week; the invite card's all-time board is a separate query.
      'leaderboard.get': (args) =>
        args.window === 'week' && ++calls <= 3
          ? rpcError(500, 'Something went wrong', 'internal')
          : {
              metric: 'solved',
              window: 'all',
              since: null,
              rows: [{ rank: 1, label: 'rival', value: 40, isMe: false, flair: null }],
              me: null,
            },
    },
  });
  await page.goto('/leaderboards');
  const error = page.getByTestId('leaderboard-error');
  await expect(error).toContainText('Couldn’t load the leaderboard.', { timeout: 15_000 });
  await expect(error).not.toContainText('migration');
  expect(calls).toBe(3);
  await error.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('leaderboard')).toContainText('rival');
  await expect(error).toHaveCount(0);
});

test('clicking your own leaderboard row opens the flair picker', async ({ page }) => {
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [],
    scenarios: [],
    profile: { longest_streak_days: 7 },
    rpc: {
      'profile.trainingTotals': () => ({ minutes: 0, activeDays: 0 }),
      // Flair titles are bought with gold (2026-12-30): this player owns Regular.
      'cosmetics.owned': () => ({ owned: ['flair:regular'] }),
      'leaderboard.get': () => ({
        metric: 'solved',
        window: 'all',
        since: null,
        rows: [
          { rank: 1, label: 'rival', value: 40, isMe: false, flair: 'grinder' },
          { rank: 2, label: 'me', value: 12, isMe: true, flair: null },
        ],
        me: null,
      }),
    },
  });
  await page.goto('/leaderboards');
  await page.getByTestId('leaderboard-me').getByRole('button', { name: 'Change your flair' }).click();
  const picker = page.getByTestId('flair-picker');
  await expect(picker).toBeVisible();
  await picker.getByTestId('flair-option-regular').click();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  // Your row shows the new pick right away.
  await expect(page.getByTestId('leaderboard-me').getByTestId('flair-badge')).toHaveText(/Regular/);
});

test('the profile links to /achievements; ?tab=leaderboards goes to /leaderboards', async ({ page }) => {
  await stubAuth(page, { usedTrainingFilter: false, blunders: [], scenarios: [] });
  await page.goto('/profile');
  await expect(page.getByTestId('achievements-section')).toHaveCount(0);
  await page.getByTestId('achievements-link').click();
  await expect(page).toHaveURL(/\/achievements$/);
  await expect(page.getByTestId('achievements-section')).toBeVisible();
  await page.goto('/achievements?tab=leaderboards');
  await expect(page).toHaveURL(/\/leaderboards$/);
});

test('an earned achievement can be shared as a branded image card', async ({ page }) => {
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [],
    scenarios: [makeScenario({ status: 'passed' })],
  });
  await page.goto('/achievements');
  await page.getByTestId('share-achievement-endgame-rescue-1').click();
  await expect(page.getByTestId('share-preview')).toBeVisible({ timeout: 10_000 });
  const download = page.waitForEvent('download');
  await page.getByTestId('share-download').click();
  expect((await download).suggestedFilename()).toBe('patternchess-endgame-rescue-1.png');
  // Unearned tiles have no share button.
  await expect(page.getByTestId('share-achievement-endgame-rescue-5')).toHaveCount(0);
});

test('the invite card copies a referral link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [],
    scenarios: [],
    profile: { referral_code: 'abcd2345', referrals_count: 2 },
    rpc: {
      'leaderboard.get': () => ({
        metric: 'solved',
        window: 'all',
        since: null,
        rows: [],
        me: { rank: 7, label: 'me', value: 3, isMe: true, flair: null },
      }),
    },
  });
  await page.goto('/leaderboards');
  const card = page.getByTestId('invite-card');
  await expect(card).toContainText('2 friends have joined so far.');
  await card.getByTestId('invite-copy').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("I'm #7 on the PatternChess leaderboard");
  expect(copied).toContain('https://patternchess.com/?ref=abcd2345');
});

test('achievements show how many players have them, and new unlocks are recorded', async ({ page }) => {
  const recorded: string[][] = [];
  await stubAuth(page, {
    usedTrainingFilter: false,
    blunders: [makeTacticBlunder()],
    scenarios: [],
    rpc: {
      'achievements.rarity': () => ({ players: 120, pct: { 'connect-lichess': 3.3, 'streak-3': 41.7 } }),
      'achievements.record': (a) => {
        recorded.push(a.ids as string[]);
        return { recorded: (a.ids as string[]).length };
      },
    },
  });
  await page.goto('/achievements');
  // Earned and rare: called out.
  await expect(page.getByTestId('achievement-rarity-connect-lichess')).toHaveText('Rare · 3.3% of players');
  // Not earned yet: the share still shows.
  await expect(page.getByTestId('achievement-rarity-streak-3')).toHaveText('42% of players');
  await expect.poll(() => recorded.flat()).toContain('connect-lichess');
});
