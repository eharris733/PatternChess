import { expect, test, type Page } from '@playwright/test';
import { E2E_USER, rpcError, stubApp, type RpcHandlers } from './helpers/api';

// Baron (supporter) tier ($12 monthly by default, or $5/month billed annually, in the visitor's price
// band): /supporter hands off to Stripe Checkout through
// /api/stripe/checkout, shows the thank-you state for active supporters,
// /profile carries "Manage subscription", and the dashboard ask appears from
// the 4th open after a finished session.

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');
}

const BASE_PROFILE = {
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
  current_streak_days: 9,
  longest_streak_days: 9,
  last_drill_local_date: daysAgo(1),
  timezone: null,
  board_theme: 'default',
  commitment_level: 'regular',
  daily_positions_goal: 10,
  daily_games_goal: 1,
  streak_freezes: 0,
};



async function stub(
  page: Page,
  opts: {
    signedIn?: boolean;
    supporter?: Record<string, unknown> | null;
    opens?: number;
    /** Distinct days trained (the Baron ask waits for 2). */
    activeDays?: number;
    profile?: Record<string, unknown>;
    rpc?: RpcHandlers;
  } = {},
) {
  const rec = await stubApp(page, {
    user: (opts.signedIn ?? true) ? E2E_USER : null,
    profile: { ...BASE_PROFILE, email_opt_in: true, app_opens: (opts.opens ?? 1) - 1, ...opts.profile },
    gameCount: 1,
    rpc: {
      'profile.bumpAppOpen': () => opts.opens ?? 1,
      'supporters.mine': () => opts.supporter ?? null,
      'profile.trainingTotals': () => ({ minutes: 30, activeDays: opts.activeDays ?? 2, positions: 20 }),
      ...opts.rpc,
    },
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('pc:last-auto-sync', JSON.stringify({ fp: 'e2e-user|tester||0|', at: Date.now() }));
  });
  return rec;
}

const ACTIVE = {
  status: 'active',
  current_period_end: new Date(Date.now() + 20 * 86_400_000).toISOString(),
  cancel_at_period_end: false,
  first_supported_at: new Date(Date.now() - 10 * 86_400_000).toISOString(),
};

test('signed out, /supporter sends sign-in back to checkout', async ({ page }) => {
  await stub(page, { signedIn: false });
  await page.goto('/supporter');
  await expect(page.getByRole('heading', { name: 'Train without limits. Lord it over the leaderboards.' })).toBeVisible();
  await expect(page.getByTestId('baron-compare')).toContainText('No daily limit');
  // Signed out, gold, the journey and crown squares get a line each (audit 4.11).
  await expect(page.getByTestId('baron-explainer')).toContainText('Only Barons can land on them.');
  // Monthly is preselected; picking annual carries through sign-in.
  await expect(page.getByTestId('supporter-plan-monthly')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('supporter-plan-annual').click();
  const link = page.getByTestId('supporter-cta').getByRole('link', { name: 'Sign in to become a Baron' });
  await expect(link).toHaveAttribute('href', '/login?next=%2Fsupporter%3Fcheckout%3Dannual');
  await link.click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page.getByTestId('login-lede')).toHaveText("Sign in and we'll take you straight to checkout.");

  // The OAuth request carries the return path as its callbackURL.
  let body: Record<string, unknown> | null = null;
  await page.route('**/api/auth/sign-in/social', async (route) => {
    body = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ json: { url: '/__oauth-stub', redirect: false } });
  });
  await page.getByRole('button', { name: /Continue with Google/i }).click();
  await expect.poll(() => body?.callbackURL ?? null).toMatch(/^http:\/\/localhost:\d+\/supporter\?checkout=annual$/);
  expect(body!.provider).toBe('google');
  expect(String(body!.errorCallbackURL)).toContain('/login?next=%2Fsupporter%3Fcheckout%3Dannual');
});

test('back from sign-in, /supporter?checkout=1 starts checkout by itself', async ({ page }) => {
  await stub(page);
  let posts = 0;
  let plan: unknown = null;
  await page.route('**/api/stripe/checkout', async (route) => {
    posts++;
    plan = (route.request().postDataJSON() as { plan?: unknown }).plan;
    await route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_resume' } });
  });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ body: '<h1>Stripe Checkout</h1>', contentType: 'text/html' }));
  await page.goto('/supporter?checkout=1');
  await page.waitForURL('https://checkout.stripe.com/**');
  expect(posts).toBe(1);
  // Older `checkout=1` links mean the default plan.
  expect(plan).toBe('monthly');
});

test('an active supporter coming back with ?checkout=1 is not sent to Stripe', async ({ page }) => {
  await stub(page, { supporter: ACTIVE });
  let posts = 0;
  await page.route('**/api/stripe/checkout', async (route) => {
    posts++;
    await route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_resume' } });
  });
  await page.goto('/supporter?checkout=1');
  await expect(page.getByText("You're a Baron. Thank you.")).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe('');
  expect(posts).toBe(0);
});

test('"Become a Baron" posts to /api/stripe/checkout and goes to Stripe', async ({ page }) => {
  await stub(page);
  // Same-origin POST: the better-auth session cookie authenticates it.
  let method: string | null = null;
  await page.route('**/api/stripe/checkout', async (route) => {
    method = route.request().method();
    await route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_e2e' } });
  });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ body: '<h1>Stripe Checkout</h1>', contentType: 'text/html' }));
  await page.goto('/supporter');
  await expect(page.getByTestId('supporter-checkout')).toHaveText('Become a Baron');
  await page.getByTestId('supporter-checkout').click();
  await page.waitForURL('https://checkout.stripe.com/**');
  expect(method).toBe('POST');
});

test('back from a paid checkout: the app welcomes the new Baron with a coin shower (audit 4.9)', async ({ page }) => {
  await stub(page, { supporter: ACTIVE });
  await page.goto('/dashboard?supporter=thanks');
  const thanks = page.getByTestId('supporter-thanks');
  await expect(thanks).toHaveAttribute('data-active', 'true');
  await expect(thanks).toContainText('Welcome, Baron');
  await expect(page.getByTestId('gold-pop').first()).toBeAttached();
});

test('an active supporter sees thanks, and /profile shows the renewal and "Manage billing"', async ({ page }) => {
  await stub(page, { supporter: ACTIVE });
  await page.goto('/supporter');
  await expect(page.getByText("You're a Baron. Thank you.")).toBeVisible();
  await expect(page.getByTestId('baron-explainer')).toHaveCount(0);
  await page.goto('/profile');
  const section = page.getByTestId('supporter-setting');
  await expect(section.getByRole('heading', { name: "You're a Baron" })).toBeVisible();
  await expect(section.getByTestId('supporter-status')).toContainText('Renews on');
  await expect(section.getByRole('button', { name: 'Manage billing' })).toBeVisible();
  await expect(section.getByTestId('profile-baron-cta')).toHaveCount(0);
});

test('the dashboard asks for support from the 4th open, once trained on two days', async ({ page }) => {
  // The course ask (open 3) comes first while a course is available and none is
  // followed; this player already answered it.
  const rec = await stub(page, {
    opens: 4,
    profile: { course_prompted_at: new Date().toISOString(), course_prompt_count: 1 },
  });
  await page.goto('/dashboard');
  const card = page.getByTestId('supporter-ask');
  await expect(card.getByText('Train past the daily limit.')).toBeVisible();
  await card.getByRole('button', { name: 'Maybe later' }).first().click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => rec.callsTo('profile.markAskPrompted')[0]?.args).toEqual({ ask: 'supporter' });
});

test('the support ask waits for a second day of training', async ({ page }) => {
  await stub(page, {
    opens: 6,
    activeDays: 1,
    profile: { course_prompted_at: new Date().toISOString(), course_prompt_count: 1 },
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('plan-step-train')).toBeVisible();
  await expect(page.getByTestId('supporter-ask')).toHaveCount(0);
});

test('closing the support ask is instant and stays closed when the write hangs or fails', async ({ page }) => {
  let release: () => void = () => {};
  await stub(page, {
    opens: 4,
    profile: { course_prompted_at: new Date().toISOString(), course_prompt_count: 1 },
    rpc: {
      // Never answers until released, then fails.
      'profile.markAskPrompted': () => new Promise((r) => (release = () => r(rpcError(500)))),
    },
  });
  await page.goto('/dashboard');
  const card = page.getByTestId('supporter-ask');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Maybe later' }).last().click();
  await expect(card).toHaveCount(0, { timeout: 500 });
  release();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('supporter-ask')).toHaveCount(0);
});

test('supporters are never asked for support', async ({ page }) => {
  await stub(page, { opens: 6, supporter: ACTIVE });
  await page.goto('/dashboard');
  await expect(page.getByTestId('plan-step-train')).toBeVisible();
  await expect(page.getByTestId('supporter-ask')).toHaveCount(0);
});

test('the page shows the price band the server picks, and /baron leads to it', async ({ page }) => {
  await stub(page);
  await page.route('**/api/stripe/pricing*', (route) =>
    route.fulfill({ json: { band: 'C', pricing: { annual: { perMonth: 2, perYear: 24 }, monthly: { perMonth: 5 } } } }),
  );
  await page.goto('/baron');
  await expect(page).toHaveURL(/\/supporter$/);
  await expect(page.getByTestId('supporter-plan-monthly')).toContainText('$5 /month');
  await expect(page.getByTestId('supporter-plan-annual')).toContainText('$2 /month');
  await expect(page.getByTestId('supporter-plan-annual')).toContainText('Billed $24 a year');
});

test('band D (India) shows cents, starts on annual and checks out annual', async ({ page }) => {
  await stub(page);
  await page.route('**/api/stripe/pricing*', (route) =>
    route.fulfill({ json: { band: 'D', pricing: { annual: { perMonth: 1.5, perYear: 18 }, monthly: { perMonth: 3 } } } }),
  );
  let body: { plan?: string } | null = null;
  await page.route('**/api/stripe/checkout', async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_e2e' } });
  });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ body: '<h1>Stripe Checkout</h1>', contentType: 'text/html' }));
  await page.goto('/supporter');
  await expect(page.getByTestId('supporter-plan-annual')).toContainText('$1.50 /month');
  await expect(page.getByTestId('supporter-plan-annual')).toContainText('Billed $18 a year');
  await expect(page.getByTestId('supporter-plan-monthly')).toContainText('$3 /month');
  await expect(page.getByTestId('supporter-plan-annual')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('supporter-checkout').click();
  await page.waitForURL('https://checkout.stripe.com/**');
  expect(body).toMatchObject({ plan: 'annual' });
});

test('/supporter shows what a Baron is, the live founder seats and Lifetime places, and checks out Lifetime', async ({ page }) => {
  await stub(page, { rpc: { 'baron.offers': () => ({ founderSeatsLeft: 73, lifetimeLeft: 4 }) } });
  let body: { plan?: string } | null = null;
  await page.route('**/api/stripe/checkout', async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_e2e' } });
  });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ body: '<h1>Stripe Checkout</h1>', contentType: 'text/html' }));
  await page.goto('/supporter');
  const showcase = page.getByTestId('baron-showcase');
  await expect(showcase.getByTestId('baron-portrait')).toBeVisible();
  // The gold row carries the player's own name and their knight rank.
  await expect(showcase.getByTestId('baron-showcase-row')).toContainText('tester');
  // The coin says Baron, so the tag is the rank alone, never "Baron · Peasant" (audit 3.9).
  await expect(showcase.getByTestId('baron-row-tag').first()).toHaveText(/^(Peasant|Page|Squire)$/i, { useInnerText: true });
  await expect(showcase.getByTestId('baron-showcase-row').first()).not.toContainText('·');
  await expect(page.getByTestId('founder-offer')).toContainText('First 100 Barons: a founder call and a diagnosis of your games');
  await expect(page.getByTestId('founder-offer-left')).toContainText('73 of 100 left');
  await expect(page.getByTestId('baron-compare')).toContainText('×2 on everything');
  // The questions are folded below the fold; "Questions" scrolls to them.
  const faq = page.getByTestId('supporter-faq');
  await expect(faq).toContainText('What happens if I cancel?');
  await expect(faq.getByText('Nothing is deleted.', { exact: false })).toBeHidden();
  await page.getByRole('button', { name: 'Questions' }).click();
  await faq.getByText('What happens if I cancel?').click();
  await expect(faq.getByText('Nothing is deleted.', { exact: false })).toBeVisible();
  await expect(page.getByTestId('supporter-plan-lifetime-left')).toHaveText('4 of 25 left');
  await expect(page.getByTestId('supporter-plan-lifetime')).toContainText('$250 once');
  await page.getByTestId('supporter-plan-lifetime').click();
  await expect(page.getByTestId('supporter-checkout')).toHaveText('Become a Lifetime Baron');
  await page.getByTestId('supporter-checkout').click();
  await page.waitForURL('https://checkout.stripe.com/**');
  expect(body).toMatchObject({ plan: 'lifetime' });
});

test('a sold-out Lifetime offer cannot be picked, and a sold-out checkout says so', async ({ page }) => {
  let left = 1;
  await stub(page, { rpc: { 'baron.offers': () => ({ founderSeatsLeft: 0, lifetimeLeft: left }) } });
  await page.route('**/api/stripe/checkout', async (route) => {
    left = 0;
    await route.fulfill({ status: 409, json: { error: 'sold_out' } });
  });
  await page.goto('/supporter');
  // No founder seats left: the offer is gone.
  await expect(page.getByTestId('founder-offer')).toHaveCount(0);
  await page.getByTestId('supporter-plan-lifetime').click();
  await page.getByTestId('supporter-checkout').click();
  await expect(page.getByText('The last Lifetime place just went. Monthly and annual are still open.')).toBeVisible();
  await expect(page.getByTestId('supporter-plan-lifetime-left')).toHaveText('Sold out');
  await expect(page.getByTestId('supporter-plan-lifetime')).toBeDisabled();
});

test('a Lifetime Baron with a founder seat sees it, with nothing to manage', async ({ page }) => {
  await stub(page, {
    supporter: {
      status: 'none',
      current_period_end: null,
      cancel_at_period_end: false,
      first_supported_at: null,
      lifetime: true,
      founder_seat: { seat: 7, call_done_at: null, diagnosis_sent_at: null },
    },
  });
  await page.goto('/supporter');
  await expect(page.getByText("You're a Baron. Thank you.")).toBeVisible();
  await expect(page.getByTestId('supporter-founder-seat')).toContainText('Baron #7 of the first 100.');
  await expect(page.getByText("You're a Lifetime Baron: nothing to renew, ever.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage subscription' })).toHaveCount(0);
  await page.goto('/profile');
  const section = page.getByTestId('supporter-setting');
  await expect(section.getByTestId('supporter-lifetime')).toContainText('Lifetime Baron. Nothing to renew.');
  await expect(section.getByTestId('supporter-founder-seat')).toContainText('Founder seat #7 of 100');
  await expect(section.getByRole('button', { name: 'Manage billing' })).toHaveCount(0);
});

test('/profile shows free players one Baron row below Look, leading to /supporter (audit 4.8)', async ({ page }) => {
  await stub(page);
  await page.goto('/profile');
  const row = page.getByTestId('profile-baron-row');
  await expect(row).toContainText('Baron: train without limits');
  await expect(row.getByTestId('knight-bust')).toHaveAttribute('data-baron', 'true');
  // Right after Look, never first.
  const sections = await page.locator('[data-settings-section]').evaluateAll((els) => els.map((e) => e.id));
  expect(sections[0]).not.toBe('supporter');
  expect(sections[sections.indexOf('supporter') - 1]).toBe('look');
  await row.click();
  await expect(page).toHaveURL(/\/supporter$/);
});
