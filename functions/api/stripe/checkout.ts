import { getSessionUser } from '../../_shared/auth';
import type { AppEnv } from '../../_shared/db';
import { checkoutReturnPath, lifetimeCheckoutParams, supporterCheckoutParams } from '../../_shared/checkoutParams';
import { attachLifetimeSession, isLiveStripeKey, isLifetimeBaron, releaseLifetime, reserveLifetime } from '../../_shared/baronOffers';
import { LIFETIME_HOLD_MINUTES } from '../../../src/lib/baronOffers';
import { isSupporterPlan } from '../../../src/lib/supporterPricing';
import { BAND_PRICING, bandForCountry, defaultPlanForBand } from '../../../src/lib/regionalPricing';
import {
  PERK_STATUSES,
  checkoutPriceId,
  crossSite,
  effectiveBand,
  json,
  linkCustomer,
  pricingCountry,
  stripeClient,
  supporterBy,
  type StripeEnv,
} from '../../_shared/supporters';

function randomLetters(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => String.fromCharCode(97 + (b % 26))).join('');
}

/**
 * POST → { url, band } of a Stripe Checkout Session for the Baron
 * (supporter) subscription: `plan` 'monthly' (the default) or 'annual', at the
 * price band of the request's country (src/lib/regionalPricing.ts; `country`
 * in the body overrides it only with Stripe test keys).
 * in `supporters` first, so every later webhook maps back through the customer.
 * Perks start from the webhook, never from the success page. The page carries
 * PatternChess branding and copy (supporterCheckoutParams). Body (optional):
 * `{ returnTo }`, the app path to come back to — Back/cancel returns there and
 * success adds `?supporter=thanks`; anything else goes to /dashboard.
 */
export const onRequestPost: PagesFunction<StripeEnv & AppEnv> = async ({ request, env }) => {
  if (crossSite(request)) return json({ error: 'cross_site' }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: 'sign_in_required' }, 401);
  // A landing guest has no real account to attach a subscription to.
  if (user.isGuest) return json({ error: 'sign_in_required' }, 401);

  const body = (await request.json().catch(() => ({}))) as { returnTo?: unknown; plan?: unknown; country?: unknown };
  if (body.plan === 'lifetime') return lifetimeCheckout(request, env, user.id, user.email ?? undefined, body.returnTo);
  // The price band comes from where the request is (test keys may override it).
  const band = effectiveBand(env, bandForCountry(pricingCountry(request, env, body.country)));
  const plan = isSupporterPlan(body.plan) ? body.plan : defaultPlanForBand(band);
  const priceId = checkoutPriceId(env, plan, band);
  if (!priceId) {
    console.error(`[checkout] no Stripe price configured for the ${plan} plan`);
    return json({ error: 'plan_unavailable' }, 503);
  }
  const stripe = stripeClient(env);
  let row = await supporterBy(env, 'user_id', user.id);
  if (row && PERK_STATUSES.has(row.status)) return json({ error: 'already_supporter' }, 409);
  // A Lifetime Baron has nothing left to subscribe to.
  if (await isLifetimeBaron(env.DB, user.id)) return json({ error: 'already_supporter' }, 409);

  if (!row) {
    const customer = await stripe.customers.create(
      { email: user.email ?? undefined, metadata: { user_id: user.id, app: 'patternchess' } },
      { idempotencyKey: `pc-customer-${user.id}` },
    );
    row = await linkCustomer(env, user.id, customer.id);
  }

  const session = await stripe.checkout.sessions.create(
    supporterCheckoutParams({
      origin: new URL(request.url).origin,
      returnPath: checkoutReturnPath(body.returnTo),
      customerId: row.stripe_customer_id,
      userId: user.id,
      priceId,
      plan,
      integrationSuffix: randomLetters(8),
      band,
      pricing: BAND_PRICING[band],
    }),
  );
  if (!session.url) return json({ error: 'no_checkout_url' }, 502);
  return json({ url: session.url, band });
};

/**
 * A Lifetime Baron checkout: one payment, and only LIFETIME_CAP ever. A place
 * is held for the session's life (reserveLifetime) and let go if Stripe
 * refuses the session. A current subscriber may buy it too: the webhook
 * then ends their subscription at the end of its paid period.
 */
async function lifetimeCheckout(
  request: Request,
  env: StripeEnv & AppEnv,
  userId: string,
  email: string | undefined,
  returnTo: unknown,
): Promise<Response> {
  const priceId = env.STRIPE_PRICE_ID_LIFETIME;
  if (!priceId) {
    console.error('[checkout] no Stripe price configured for Lifetime');
    return json({ error: 'plan_unavailable' }, 503);
  }
  if (await isLifetimeBaron(env.DB, userId)) return json({ error: 'already_supporter' }, 409);

  const expiresAt = Math.floor(Date.now() / 1000) + LIFETIME_HOLD_MINUTES * 60 + 30;
  // Held a little past the session's own expiry, so a payment in its last second still has its place.
  const reservedUntil = new Date((expiresAt + 300) * 1000).toISOString();
  const live = isLiveStripeKey(env.STRIPE_SECRET_KEY);
  if (!(await reserveLifetime(env.DB, { userId, live, reservedUntil }))) return json({ error: 'sold_out' }, 409);

  try {
    const stripe = stripeClient(env);
    let row = await supporterBy(env, 'user_id', userId);
    if (!row) {
      const customer = await stripe.customers.create(
        { email, metadata: { user_id: userId, app: 'patternchess' } },
        { idempotencyKey: `pc-customer-${userId}` },
      );
      row = await linkCustomer(env, userId, customer.id);
    }
    const session = await stripe.checkout.sessions.create(
      lifetimeCheckoutParams({
        origin: new URL(request.url).origin,
        returnPath: checkoutReturnPath(returnTo),
        customerId: row.stripe_customer_id,
        userId,
        priceId,
        integrationSuffix: randomLetters(8),
        expiresAt,
      }),
    );
    if (!session.url) throw new Error('no checkout url');
    await attachLifetimeSession(env.DB, userId, session.id);
    return json({ url: session.url, band: 'A' });
  } catch (err) {
    await releaseLifetime(env.DB, userId);
    throw err;
  }
}
