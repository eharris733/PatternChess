import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { stubApp } from './helpers/api';

const ADMIN_EMAIL = 'elliotmharris@gmail.com';

const KPIS = {
  totals: { signups: 12, connected: 9, synced: 7, foundBlunders: 5, trained: 3 },
  activity: { dau: 2, wau: 5, mau: 8 },
  signupsByDay: [
    { date: '2026-05-20', count: 3 },
    { date: '2026-05-21', count: 1 },
    { date: '2026-05-25', count: 5 },
    { date: '2026-05-30', count: 3 },
  ],
  platforms: [
    { platform: 'lichess', users: 6, games: 120 },
    { platform: 'chess.com', users: 4, games: 80 },
  ],
  recentSignups: [
    {
      email: 'player@example.com',
      displayName: 'Player One',
      createdAt: '2026-05-30T10:00:00Z',
      connected: true,
      synced: true,
      foundBlunders: true,
      trained: true,
      games: 10,
      blunders: 4,
      lichessUsername: 'playerlich',
      chesscomUsername: 'playercc',
      trainingSessions: 7,
      lastSessionAt: '2026-05-31T09:00:00Z',
      lastActive: '2026-05-31T09:00:00Z',
    },
  ],
  landingFunnel: { views: 200, entered: 60, converted: 12 },
  viewsByDay: [
    { date: '2026-05-29', count: 90 },
    { date: '2026-05-30', count: 110 },
  ],
  leads: [
    {
      username: 'magnus',
      platform: 'lichess',
      attempts: 2,
      lastSeen: '2026-05-30T11:00:00Z',
      converted: true,
    },
    {
      username: 'hikaru',
      platform: 'chesscom',
      attempts: 1,
      lastSeen: '2026-05-29T08:00:00Z',
      converted: false,
    },
  ],
  trainingAnalytics: {
    avgDurationSeconds: 720,
    medianDurationSeconds: 540,
    sessionsWithDuration: 24,
    sessionsByDay: [
      { date: '2026-05-29', count: 2 },
      { date: '2026-05-30', count: 5 },
      { date: '2026-05-31', count: 3 },
    ],
    topTrainees: [
      { email: 'big@trainer.com', displayName: 'Big Trainer', sessions: 17 },
      { email: 'medium@trainer.com', displayName: null, sessions: 12 },
      { email: 'small@trainer.com', displayName: null, sessions: 4 },
    ],
  },
};

// admin.outreachLeads payload for the win-back panel's default `demo_only` tab.
const OUTREACH = {
  segment: 'demo_only',
  counts: { demo_only: 1 },
  rows: [
    {
      leadKey: 'lichess:magnus',
      platform: 'lichess',
      username: 'magnus',
      email: null,
      since: '2026-05-29T08:00:00Z',
      lastSeen: '2026-05-30T11:00:00Z',
      attempts: 2,
      blunders: null,
      fact: null,
      contactedAt: null,
      note: null,
      variant: null,
      signedUp: false,
      trainedSinceContact: false,
    },
  ],
};

const EMAIL_STATS = {
  optedIn: 12,
  reachable: 10,
  noAddress: 70,
  prompted: 40,
  confirmPending: 2,
  unsubscribed30d: 1,
  returnRate: { reachable: { accounts: 10, trained: 4 }, other: { accounts: 160, trained: 8 } },
  kinds: [
    {
      kind: 'daily_plan',
      sent: 20,
      returned: 5,
      clicked: 6,
      clicks: 9,
      clickRate: 0.3,
      people: 8,
      peopleReturned: 3,
      peopleReturnRate: 3 / 8,
    },
    { kind: 'welcome', sent: 30, returned: 12, clicked: 2, clicks: 2, clickRate: 2 / 30, people: 30, peopleReturned: 12, peopleReturnRate: null },
  ],
  variants: [
    { kind: 'daily_plan', variant: 'daily_plan:s1.p1.o1.c1', sent: 12, returned: 4, clicked: 5, clickRate: 5 / 12, returnRate: 4 / 12 },
    { kind: 'daily_plan', variant: 'daily_plan:s2.p1.o2.c1', sent: 8, returned: 1, clicked: 1, clickRate: 1 / 8, returnRate: 1 / 8 },
  ],
  holdout: [
    {
      kind: 'daily_plan',
      treated: 20,
      treatedReturned: 5,
      treatedReturnRate: 0.25,
      held: 6,
      heldReturned: 0,
      heldReturnRate: 0,
      treatedPeople: 8,
      treatedPeopleReturned: 3,
      treatedPeopleRate: 3 / 8,
      heldPeople: 2,
      heldPeopleReturned: 0,
      heldPeopleRate: 0,
      lift: null,
      liftMargin: null,
    },
  ],
  allReminders: {
    treatedPeople: 137,
    treatedPeopleReturned: 31,
    treatedPeopleRate: 31 / 137,
    heldPeople: 20,
    heldPeopleReturned: 3,
    heldPeopleRate: 3 / 20,
    lift: 31 / 137 - 3 / 20,
    liftMargin: 0.17,
  },
  links: [
    { kind: 'daily_plan', link: 'train', clicks: 7, sends: 5 },
    { kind: 'daily_plan', link: 'drill', clicks: 2, sends: 2 },
  ],
};

const UPGRADES = {
  target: 0.04,
  windowDays: 14,
  cohortDays: 60,
  rolling: { signups: 150, checkout: 5, paid: 2, from: '2026-10-16', to: '2026-12-15' },
  months: [
    { cohort: '2026-12', signups: 90, matured: 40, checkout: 3, paid: 1, paidEver: 1 },
    { cohort: '2026-11', signups: 95, matured: 95, checkout: 2, paid: 1, paidEver: 1 },
  ],
  payingNow: 1,
  paidEver: 2,
  payers: [
    { cohort: '2026-12', daysToPay: 0, source: 'stripe' },
    { cohort: '2026-11', daysToPay: 3, source: 'stripe' },
  ],
};

// Signs in as `email` (the admin gate is ADMIN_EMAILS vs the session email)
// and answers the admin.* RPCs; a positive game count keeps the onboarding
// gate hidden.
async function stub(
  page: Page,
  email: string,
  opts: {
    gameCount?: number;
    kpis?: unknown;
    userList?: unknown;
    retention?: unknown;
    outreach?: unknown;
    socialQueue?: unknown;
  } = {},
) {
  const { gameCount = 3, kpis = null, userList = null, retention = null, outreach = null, socialQueue = null } = opts;
  return stubApp(page, {
    user: { id: '00000000-0000-0000-0000-000000000001', email, name: 'Tester', emailVerified: true },
    gameCount,
    rpc: {
      'admin.kpis': () => kpis,
      'admin.retention': () => retention,
      'admin.emailStats': () => EMAIL_STATS,
      'admin.upgrades': () => UPGRADES,
      'admin.outreachLeads': () => outreach,
      'admin.userList': () => userList ?? [],
      'admin.socialQueue': () => socialQueue,
      'admin.socialSetStatus': () => null,
    },
  });
}

const SOCIAL_POST = {
  blunder_id: 'b1',
  hook_template: 'blundered-at',
  motif: 'missedMate',
  caption: 'I blundered this at 2056 blitz. Can you find what I missed?',
  tiktok_caption: 'I blundered this at 2056 blitz. patternchess.com #chesstok',
  puzzle: {
    fen: '5rrk/pp3p1p/4bPpQ/n2p4/3P2P1/4BR2/P1r2RKP/3q4 w - - 0 30',
    side: 'white',
    rating: 2056,
    timeControl: 'blitz',
    played: 'Rxc2',
    solution: ['Qxh7+', 'Kxh7', 'Rh3#'],
    motifLabel: 'Missed mate',
    hook: 'blundered-at',
  },
  // Same-origin so the test never reaches the network (production media is on social.patternchess.com).
  media_url: '/video/none.mp4',
  poster_url: null,
  permalink: null,
  ig_error: null,
  tiktok_status: null,
  tiktok_error: null,
  plays: null,
  reach: null,
  likes: null,
  comments: null,
  saves: null,
  shares: null,
  insights_at: null,
  posted_at: null,
  format: 'blunder',
  fell_count: null,
  script: null,
  script_source: null,
  voice: null,
  buffer_ig_post_id: null,
  buffer_tiktok_post_id: null,
  buffer_error: null,
};

const FALL_POST = {
  ...SOCIAL_POST,
  blunder_id: 'trap:rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq -|g7g6',
  format: 'fall',
  fell_count: 11,
  puzzle: {
    format: 'fall',
    fen: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
    side: 'black',
    rating: null,
    timeControl: null,
    played: 'g6',
    refutation: ['Qxe5+', 'Qe7', 'Qxh8'],
    solution: ['Nc6'],
    motifLabel: null,
    fellCount: 11,
    headline: '11 players fell for this',
    hook: 'would-you-fall',
  },
  script: {
    hookStyle: 'would-you-fall',
    headline: '11 players fell for this',
    subline: 'Black to move. Find it.',
    beats: {
      hook: '11 PatternChess players fell for this. Would you?',
      challenge: 'Pause now. Find the move for Black.',
      played: 'Most people play g6. It loses the rook.',
      refutation: 'Queen takes e5, check. Queen e7. Then queen takes h8.',
      reveal: 'The answer is knight c6.',
      cta: 'PatternChess finds the traps you fall for.',
    },
    captionLead: '11 PatternChess players fell for this. Would you?',
  },
  script_source: 'claude',
  voice: 'am_michael',
};

const SOCIAL_QUEUE = {
  today: '2026-11-22',
  upcoming: [
    { ...SOCIAL_POST, id: 'q1', scheduled_for: '2026-11-23', status: 'queued' },
    { ...SOCIAL_POST, id: 'v1', scheduled_for: '2026-11-24', status: 'vetoed' },
    { ...FALL_POST, id: 'f1', scheduled_for: '2026-11-25', status: 'queued' },
  ],
  recent: [
    {
      ...SOCIAL_POST,
      id: 'p1',
      scheduled_for: '2026-11-21',
      status: 'posted',
      permalink: 'https://www.instagram.com/reel/abc/',
      tiktok_status: 'SEND_TO_USER_INBOX',
      plays: 1234,
      saves: 12,
    },
    {
      ...SOCIAL_POST,
      id: 'p2',
      scheduled_for: '2026-11-20',
      status: 'posted',
      buffer_ig_post_id: 'buf-ig-1',
      buffer_tiktok_post_id: 'buf-tt-1',
      tiktok_status: 'sent',
      buffer_error: null,
    },
  ],
};

const rw = (counts: Record<string, [number, number]>) =>
  Object.fromEntries(
    ['d1', 'd7', 'd30', 'w1', 'w2', 'w4', 'w8'].map((k) => {
      const [retained, eligible] = counts[k] ?? [0, 0];
      return [k, { retained, eligible }];
    }),
  );
const rc = (cohort: string, signups: number, trained: number, counts: Record<string, [number, number]>) => ({
  cohort,
  signups,
  trained,
  trained2Days: Math.round(trained / 2),
  trained5Days: Math.round(trained / 5),
  windows: rw(counts),
});
const RETENTION = {
  windows: [
    { key: 'd1', label: 'D1', start: 1, end: 1 },
    { key: 'd7', label: 'D7', start: 7, end: 7 },
    { key: 'd30', label: 'D30', start: 30, end: 30 },
    { key: 'w1', label: 'Week 1', start: 1, end: 7 },
    { key: 'w2', label: 'Week 2', start: 8, end: 14 },
    { key: 'w4', label: 'Week 4', start: 22, end: 28 },
    { key: 'w8', label: 'Week 8', start: 50, end: 56 },
  ],
  all: rc('all', 120, 92, {
    d1: [26, 110],
    d7: [9, 100],
    d30: [3, 75],
    w1: [40, 100],
    w2: [20, 95],
    w4: [4, 80],
    w8: [1, 20],
  }),
  byWeek: [
    rc('2026-11-23', 12, 10, { d1: [3, 9] }),
    rc('2026-11-16', 20, 16, { d1: [5, 20], d7: [1, 12], w1: [6, 12] }),
  ],
  byMonth: [
    rc('2026-11', 40, 33, { d1: [9, 38], d7: [2, 28], w1: [10, 28] }),
    rc('2026-10', 50, 39, { d1: [12, 50], d7: [5, 50], w1: [20, 50], w2: [10, 50], w4: [4, 45] }),
  ],
  weeks: [
    { week: '2026-09-28', active: 17, returning: 5 },
    { week: '2026-10-05', active: 31, returning: 7 },
  ],
};

test('admin sees signup-cohort retention at /analytics', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await stub(page, ADMIN_EMAIL, { kpis: KPIS, retention: RETENTION });
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible({ timeout: 20_000 });

  const card = page.getByTestId('retention-card');
  await expect(card).toBeVisible();
  // Week 4: 4 of 80 (5%), whole interval under the 15% target → fix first.
  await expect(card.getByTestId('retention-verdict')).toContainText('Fix retention before scaling');
  await expect(card.getByTestId('retention-verdict')).toContainText('4 of 80 users');
  await expect(card.getByText('Duolingo (est.)')).toBeVisible();
  await expect(card.getByRole('cell', { name: /^Nov 23/ })).toBeVisible();
  await expect(card.getByText(/Shipped: Free daily limits/)).toBeVisible();
  await card.getByRole('tab', { name: 'Monthly' }).click();
  await expect(card.getByText('Oct 2026')).toBeVisible();
  await expect(card.getByText('7 + 24 new')).toBeVisible();

  expect(errors, errors.join('\n')).toHaveLength(0);
});

test('admin sees the KPI dashboard at /analytics', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await stub(page, ADMIN_EMAIL, { kpis: KPIS, outreach: OUTREACH });
  await page.goto('/analytics');

  await expect(page).toHaveURL(/\/analytics$/);
  // Wait for the admin-gated content (not the auth "Loading…" placeholder).
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Find-your-blunders funnel', { exact: true })).toBeVisible();
  await expect(page.getByText('player@example.com')).toBeVisible();
  await expect(page.getByRole('link', { name: /analytics/i })).toBeVisible();
  // landing funnel (from the landing_funnel migration)
  await expect(page.getByText('Landing funnel', { exact: true })).toBeVisible();
  await expect(page.getByText('Entered a username', { exact: true })).toBeVisible();
  // win-back queue (replaced the leads card in the lead_outreach migration)
  await expect(page.getByText('Win-back', { exact: true })).toBeVisible();
  await expect(page.getByText('magnus', { exact: true })).toBeVisible();
  // training engagement card (from the admin_drilldown migration)
  await expect(page.getByText('Training engagement', { exact: true })).toBeVisible();
  await expect(page.getByText('Avg session')).toBeVisible();
  await expect(page.getByText('Median session')).toBeVisible();
  await expect(page.getByText('big@trainer.com')).toBeVisible();

  expect(errors, errors.join('\n')).toHaveLength(0);
});

test('clicking a KPI tile opens a drill-down with hyperlinked handles', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const userList = [
    {
      email: 'trained@example.com',
      displayName: null,
      createdAt: '2026-05-29T12:00:00Z',
      lichessUsername: 'magnusc',
      chesscomUsername: 'hikarunakamura',
      connected: true,
      synced: true,
      foundBlunders: true,
      trained: true,
      games: 25,
      blunders: 11,
      trainingSessions: 12,
      lastSessionAt: '2026-05-31T08:00:00Z',
      lastActive: '2026-05-31T08:00:00Z',
    },
  ];

  await stub(page, ADMIN_EMAIL, { kpis: KPIS, userList, outreach: OUTREACH });
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible({ timeout: 20_000 });

  // Click the "Trained" KPI tile.
  await page.getByRole('button', { name: /Trained\s+3/ }).first().click();

  // Modal opens with the right title.
  const modal = page.getByRole('dialog', { name: 'Trained' });
  await expect(modal).toBeVisible();
  await expect(modal.getByText('trained@example.com')).toBeVisible();
  await expect(modal.getByText('12 sessions')).toBeVisible();

  // Handles are real hyperlinks opening in a new tab.
  const lichessLink = modal.getByRole('link', { name: 'lichess.org/@/magnusc' });
  await expect(lichessLink).toHaveAttribute('href', 'https://lichess.org/@/magnusc');
  await expect(lichessLink).toHaveAttribute('target', '_blank');
  await expect(lichessLink).toHaveAttribute('rel', /noopener/);

  const ccLink = modal.getByRole('link', { name: 'chess.com/member/hikarunakamura' });
  await expect(ccLink).toHaveAttribute('href', 'https://www.chess.com/member/hikarunakamura');

  // Esc closes.
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  // Recent signups shows training-session count + linked handles.
  await expect(page.getByText('7 sessions · 10 games · 4 blunders')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'lichess.org/@/playerlich' }),
  ).toHaveAttribute('href', 'https://lichess.org/@/playerlich');

  // Win-back lead handle is a link.
  await expect(
    page.getByRole('link', { name: 'lichess.org/@/magnus' }),
  ).toHaveAttribute('href', 'https://lichess.org/@/magnus');

  expect(errors, errors.join('\n')).toHaveLength(0);
});

test('admin edits and sends a win-back question to a Lichess lead', async ({ page }) => {
  const rec = await stub(page, ADMIN_EMAIL, { kpis: KPIS, outreach: OUTREACH });
  await page.goto('/analytics');
  const box = page.getByRole('textbox', { name: 'Outreach message' });
  await expect(box).toBeVisible({ timeout: 20_000 });
  // Grassroots voice: a small team writing to one player, no link.
  await expect(box).toHaveValue(/^hey magnus[,!] .*PatternChess/);
  await expect(box).toHaveValue(/two of us/);
  await expect(box).not.toHaveValue(/https?:/);
  // "Other version" switches the wording (and the recorded variant).
  const first = await box.inputValue();
  await page.getByRole('button', { name: 'Other version' }).click();
  await expect(box).not.toHaveValue(first);
  await expect(page.getByTestId('lead-lichess:magnus')).toContainText(/demo_only\/plain\/[ab]/);

  await box.fill('hey magnus, quick one: what made you close the tab?');
  await page.getByRole('button', { name: 'Send on Lichess' }).click();
  const call = await rec.waitFor('admin.sendLichessMessage');
  expect(call.args).toMatchObject({
    leadKey: 'lichess:magnus',
    segment: 'demo_only',
    text: 'hey magnus, quick one: what made you close the tab?',
    variant: expect.stringMatching(/^demo_only\/plain\/[ab]\+edited$/),
  });
});

// Five rated Caro-Kanns magnus lost as Black, as Lichess's PGN export streams them.
function caroKannLosses(n: number): string {
  return Array.from(
    { length: n },
    (_, i) => `[Event "Rated blitz game"]
[Site "https://lichess.org/abcd123${i}"]
[White "opp${i}"]
[Black "magnus"]
[Result "1-0"]
[UTCDate "2026.12.0${i + 1}"]
[UTCTime "10:00:00"]
[TimeControl "300+0"]

1. e4 c6 2. d4 d5 3. e5 Bf5 4. Nf3 e6 5. Be2 c5 1-0
`,
  ).join('\n');
}

test('admin looks at a demo lead\'s games and the message leads with what they found', async ({ page }) => {
  const rec = await stub(page, ADMIN_EMAIL, { kpis: KPIS, outreach: OUTREACH });
  await page.route('https://lichess.org/api/games/user/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/x-chess-pgn', body: caroKannLosses(5) }),
  );
  await page.goto('/analytics');
  const box = page.getByRole('textbox', { name: 'Outreach message' });
  await expect(box).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Look at their games' }).click();
  await expect(box).toHaveValue(/you've lost 5 of your last 5 games as Black in the Caro-Kann Defense/, {
    timeout: 20_000,
  });
  await expect(box).not.toHaveValue(/https?:/);
  await page.getByRole('button', { name: 'Send on Lichess' }).click();
  const call = await rec.waitFor('admin.sendLichessMessage');
  expect(call.args).toMatchObject({ variant: expect.stringMatching(/^demo_only\/fact\/[ab]$/) });
});

test('admin runs the chess.com queue: copy + open, sent, next', async ({ page }) => {
  const ccLead = (username: string) => ({
    ...OUTREACH.rows[0],
    leadKey: `chesscom:${username}`,
    platform: 'chesscom',
    username,
  });
  const outreach = { ...OUTREACH, rows: [ccLead('anna'), ccLead('boris'), OUTREACH.rows[0]] };
  // Record popups and clipboard writes instead of opening chess.com.
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[]; __copied: string[] };
    w.__opened = [];
    w.__copied = [];
    window.open = ((url?: string | URL) => {
      w.__opened.push(String(url));
      return null;
    }) as typeof window.open;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void w.__copied.push(t) },
    });
  });
  const rec = await stub(page, ADMIN_EMAIL, { kpis: KPIS, outreach });
  // Each step looks at the lead's public games first; these have none.
  await page.route('https://api.chess.com/pub/player/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ archives: [] }) }),
  );
  await page.goto('/analytics');

  const queue = page.getByTestId('chesscom-queue');
  await queue.getByRole('button', { name: 'Message chess.com leads (2)' }).click({ timeout: 20_000 });
  await expect(queue).toContainText('chess.com 1 of 2: anna');
  await queue.getByRole('button', { name: 'Copy + open chess.com' }).click();

  const recorded = () =>
    page.evaluate(() => {
      const w = window as unknown as { __opened: string[]; __copied: string[] };
      return { opened: [...w.__opened], copied: [...w.__copied] };
    });
  let r = await recorded();
  expect(r.opened).toEqual(['https://www.chess.com/messages/compose/anna']);
  expect(r.copied[0]).toMatch(/^hey anna[,!] .*PatternChess/);

  await queue.getByRole('button', { name: 'Sent, next' }).click();
  const marked = await rec.waitFor('admin.markContacted');
  expect(marked.args).toMatchObject({
    leadKey: 'chesscom:anna',
    segment: 'demo_only',
    variant: expect.stringMatching(/^demo_only\/plain\/[ab]$/),
  });
  // The next lead waits to be read: nothing opens until you click.
  await expect(queue).toContainText('chess.com 2 of 2: boris');
  await queue.getByRole('button', { name: 'Copy + open chess.com' }).click();
  r = await recorded();
  expect(r.opened).toEqual([
    'https://www.chess.com/messages/compose/anna',
    'https://www.chess.com/messages/compose/boris',
  ]);
  expect(r.copied[1]).toMatch(/^hey boris/);

  await queue.getByRole('button', { name: 'Skip' }).click();
  await expect(queue).toContainText('Queue done: 1 sent.');
  expect(rec.callsTo('admin.markContacted')).toHaveLength(1);
});

test("can't-message leads: marked rows lose their actions, and any lead can be marked", async ({ page }) => {
  const closedLead = {
    ...OUTREACH.rows[0],
    leadKey: 'lichess:mike',
    username: 'mike',
    unreachableAt: '2026-12-02T05:00:00Z',
    unreachableReason: 'lichess_closed',
  };
  const ccLead = { ...OUTREACH.rows[0], leadKey: 'chesscom:anna', platform: 'chesscom', username: 'anna' };
  const outreach = { ...OUTREACH, rows: [OUTREACH.rows[0], ccLead, closedLead] };
  const rec = await stub(page, ADMIN_EMAIL, { kpis: KPIS, outreach });
  await page.goto('/analytics');

  const mike = page.getByTestId('lead-lichess:mike');
  await expect(mike).toContainText("Can't message", { timeout: 20_000 });
  await expect(mike).toContainText("Doesn't accept new messages on Lichess");
  await expect(mike.getByRole('button', { name: 'Send on Lichess' })).toHaveCount(0);
  await expect(mike.getByRole('textbox')).toHaveCount(0);
  // The chess.com queue counts only leads that can still be messaged.
  await expect(page.getByRole('button', { name: 'Message chess.com leads (1)' })).toBeVisible();

  await mike.getByRole('button', { name: "Undo can't message" }).click();
  expect((await rec.waitFor('admin.unmarkUnreachable')).args).toEqual({ leadKey: 'lichess:mike' });

  await page.getByTestId('lead-lichess:magnus').getByRole('button', { name: "Can't message" }).click();
  expect((await rec.waitFor('admin.markUnreachable')).args).toEqual({ leadKey: 'lichess:magnus' });
});

test('admin sees email reach and return rates at /analytics', async ({ page }) => {
  await stub(page, ADMIN_EMAIL, { kpis: KPIS, retention: RETENTION });
  await page.goto('/analytics');
  const card = page.getByTestId('email-stats-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText('10 reachable');
  await expect(card).toContainText('70 with no address');
  // Reminders pooled by player: mailed vs held back, with the lift and its margin.
  await expect(card.getByTestId('email-lift')).toContainText('mailed 23% (31 of 137)');
  await expect(card.getByTestId('email-lift')).toContainText('held back 15% (3 of 20)');
  await expect(card.getByTestId('email-lift-value')).toHaveText('+8 pts ± 17');
  const kinds = card.getByTestId('email-kinds');
  await expect(kinds.getByRole('cell', { name: 'Daily plan' })).toBeVisible();
  // Per kind: players, click rate, players who came back, held-back players.
  const plan = kinds.getByRole('row', { name: /Daily plan/ });
  await expect(plan).toContainText('30%');
  await expect(plan).toContainText('38% (3)');
  await expect(plan).toContainText('0% of 2');
  // Welcome goes out at sign-up: no return rate.
  await expect(kinds.getByRole('row', { name: /Welcome/ }).getByRole('cell').nth(4)).toHaveText('–');
  await expect(card.getByTestId('email-variants')).toContainText('daily_plan:s1.p1.o1.c1');
  await expect(card.getByTestId('email-links')).toContainText('Daily plan train');
});

test('admin sees paid conversion against the 4% goal first on /analytics', async ({ page }) => {
  await stub(page, ADMIN_EMAIL, { kpis: KPIS, retention: RETENTION });
  await page.goto('/analytics');
  const card = page.getByTestId('upgrade-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card.getByTestId('upgrade-rate')).toHaveText('1.3%');
  await expect(card).toContainText('2 of 150 · target 4%');
  await expect(card).toContainText('4 more payers in this cohort would reach it.');
  await expect(card).toContainText('Opened checkout: 5 (3.3%)');
  await expect(card.getByTestId('upgrade-months')).toContainText('1 (2.5%)');
  await expect(card.getByTestId('upgrade-payers')).toContainText('0, 3');
  // The goals lead the page: upgrades, then retention.
  const first = await page.locator('[data-testid="upgrade-card"], [data-testid="retention-card"]').first().getAttribute('data-testid');
  expect(first).toBe('upgrade-card');
});

test('admin sees sign-ups by channel and switches the window', async ({ page }) => {
  await stub(page, ADMIN_EMAIL, { kpis: KPIS, retention: RETENTION });
  // Registered after the stub, so this route wins for admin.signupChannels.
  await page.route('**/api/rpc/admin.signupChannels', async (route) => {
    const days = (route.request().postDataJSON() as { days?: number }).days;
    const report =
      days === 30
        ? {
            total: 10,
            channels: [
              { channel: 'unknown', count: 5 },
              { channel: 'reddit', count: 3 },
              { channel: 'other', count: 2 },
            ],
            otherSites: [{ host: 'chessforums.org', count: 2 }],
            landingPaths: [
              { path: '/', count: 3 },
              { path: '/watch', count: 1 },
            ],
            withLandingPath: 4,
          }
        : { total: 0, channels: [], otherSites: [], landingPaths: [], withLandingPath: 0 };
    await route.fulfill({ json: { data: report } });
  });
  await page.goto('/analytics');
  const card = page.getByTestId('signup-channels-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText('10 sign-ups');
  await expect(card).toContainText('Reddit');
  await expect(card).toContainText('30%');
  await expect(card).toContainText('chessforums.org (2)');
  await expect(card).toContainText('First page · 4 of 10 recorded');
  await expect(card).toContainText('/watch (1)');
  await card.getByRole('tab', { name: '7d' }).click();
  await expect(card).toContainText('No sign-ups in this window.');
});

test('admin reviews the daily puzzle-video queue: veto and restore', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const rpc = await stub(page, ADMIN_EMAIL, { kpis: KPIS, retention: RETENTION, socialQueue: SOCIAL_QUEUE });
  await page.goto('/analytics');
  const card = page.getByTestId('social-queue-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  const posts = card.getByTestId('social-post');
  await expect(posts).toHaveCount(5);
  await expect(posts.nth(0)).toContainText('Queued');
  await expect(posts.nth(0)).toContainText('answer Qxh7+ Kxh7 Rh3#');
  await expect(posts.nth(1)).toContainText('Vetoed: will not post');
  // The fall format: counts, the punishment and the folded voiceover script.
  await expect(posts.nth(2).getByTestId('social-post-puzzle')).toContainText('11 players played g6');
  await expect(posts.nth(2).getByTestId('social-post-puzzle')).toContainText('Qxe5+ Qe7 Qxh8');
  const script = posts.nth(2).getByTestId('social-post-script');
  await expect(script).toContainText('written by Claude, voice am_michael');
  await script.locator('summary').click();
  await expect(script).toContainText('Queen takes e5, check.');
  await expect(posts.nth(3)).toContainText('1,234 views');
  await expect(posts.nth(3)).toContainText('TikTok draft is in your inbox');
  await expect(posts.nth(3).getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/reel/abc/');
  await expect(posts.nth(4).getByTestId('social-post-buffer')).toContainText('Instagram scheduled · TikTok sent');
  await posts.nth(0).getByRole('button', { name: 'Veto' }).click();
  await rpc.waitFor('admin.socialSetStatus', (a) => a.id === 'q1' && a.status === 'vetoed');
  await posts.nth(1).getByRole('button', { name: 'Restore' }).click();
  await rpc.waitFor('admin.socialSetStatus', (a) => a.id === 'v1' && a.status === 'queued');
  expect(errors, errors.join('\n')).toHaveLength(0);
});

test('non-admin is redirected away from /analytics', async ({ page }) => {
  await stub(page, 'tester@example.com', { gameCount: 3 });
  await page.goto('/analytics');

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('link', { name: /analytics/i })).toHaveCount(0);
});
