import { getSessionUser } from '../../_shared/auth';
import type { AppEnv } from '../../_shared/db';
import { checkoutReturnPath, supporterCheckoutParams } from '../../_shared/checkoutParams';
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
