import type Stripe from 'stripe';
import { SUPPORTER_PRICING, type SupporterPlan } from '../../src/lib/supporterPricing';
import { LIFETIME_CAP, LIFETIME_PRICE_USD } from '../../src/lib/baronOffers';
import { bandForCountry, isPriceBand, type BandPricing, type PriceBand, formatUsd } from '../../src/lib/regionalPricing';

/**
 * PatternChess look for the hosted Checkout page: each session carries its own
 * display name, colours (the default board theme's paper and gold,
 * src/styles/themes.css) and copy, so it never depends on the account's
 * dashboard branding. The public business name on card statements and receipts
 * is a dashboard setting, outside this code.
 */
export const CHECKOUT_BRANDING = {
  display_name: 'PatternChess',
  background_color: '#F4F4F0',
  button_color: '#8B6914',
  border_style: 'rectangular',
  font_family: 'inter',
} as const satisfies Stripe.Checkout.SessionCreateParams.BrandingSettings;

/**
 * Shown above the pay button, per plan, in the player's price band
 * (src/lib/regionalPricing.ts). Adaptive Pricing may show the charge in local
 * currency, so amounts say US$.
 */
export function checkoutSubmitMessage(plan: SupporterPlan, pricing: BandPricing = SUPPORTER_PRICING): string {
  const price =
    plan === 'annual'
      ? `US$${formatUsd(pricing.annual.perYear)} a year (US$${formatUsd(pricing.annual.perMonth)} a month, billed annually)`
      : `US$${formatUsd(pricing.monthly.perMonth)} a month`;
  return `PatternChess Baron: ${price}. Unlimited training for you, and daily training stays free for everyone. Cancel any time from your profile.`;
}

/** Band A copy per plan, no trial. */
export const CHECKOUT_SUBMIT_MESSAGE: Record<SupporterPlan, string> = {
  annual: checkoutSubmitMessage('annual'),
  monthly: checkoutSubmitMessage('monthly'),
};

/**
 * A discounted-band checkout (session metadata.band) paid with a billing
 * address in a dearer band, e.g. a VPN from India and a US card: "band C,
 * billing US (band A)". Null when it matches or the country is unknown. The
 * webhook logs it and never blocks the payment.
 */
export function bandMismatch(session: Pick<Stripe.Checkout.Session, 'metadata' | 'customer_details'>): string | null {
  const charged = session.metadata?.band;
  if (!isPriceBand(charged) || charged === 'A') return null;
  const country = session.customer_details?.address?.country;
  if (!country) return null;
  const home = bandForCountry(country);
  // Bands are letters in price order: A (full) < B < C (cheapest).
  return home < charged ? `band ${charged}, billing ${country} (band ${home})` : null;
}

/** Shown under the pay button, before payment. */
export const CHECKOUT_AFTER_SUBMIT_MESSAGE =
  'Billed by EH Solutions LLC, the company behind PatternChess. Your daily training stays free either way.';

/** Stripe fetches the icon itself, so only a public https origin can serve it. */
function publicIconUrl(origin: string): string | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return null;
  return `${url.origin}/app-icon-512.png`;
}

/**
 * Where Checkout returns to: a same-origin app path the client passed (the page
 * the player upgraded from), else the dashboard. Never another origin and
 * never a fragment (Stripe keeps the URL as given).
 */
export function checkoutReturnPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/dashboard';
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/dashboard';
  const base = 'https://return.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return '/dashboard';
  }
  if (url.origin !== base || url.pathname === '/login' || url.pathname === '/') return '/dashboard';
  url.searchParams.delete('supporter');
  url.searchParams.delete('checkout');
  return url.pathname + url.search;
}

/** The sales pages: a checkout started there comes back to the app, never to the pitch again (audit 4.9). */
const SALES_PAGES = new Set(['/supporter', '/baron']);

/**
 * Where a paid checkout lands: `path` with `supporter=thanks` added (the app
 * shell celebrates). From a sales page that's the dashboard; Back/cancel
 * still returns to the page itself.
 */
export function withThanks(path: string): string {
  const pathname = path.split('?')[0];
  const to = SALES_PAGES.has(pathname) ? '/dashboard' : path;
  return to + (to.includes('?') ? '&' : '?') + 'supporter=thanks';
}

export interface CheckoutInput {
  origin: string;
  /** Same-origin path to come back to (checkoutReturnPath). */
  returnPath: string;
  customerId: string;
  userId: string;
  priceId: string;
  /** Which plan `priceId` is (picks the copy). */
  plan: SupporterPlan;
  /** Suffix for Stripe's integration_identifier. */
  integrationSuffix: string;
  /** The price band charged (session metadata, for the webhook's country check). */
  band?: PriceBand;
  /** The band's prices, for the copy (band A when absent). */
  pricing?: BandPricing;
}

/** Shown above the pay button for a Lifetime Baron. */
export function lifetimeSubmitMessage(): string {
  return `PatternChess Lifetime Baron: US$${LIFETIME_PRICE_USD}, paid once. Baron for as long as PatternChess runs. Only ${LIFETIME_CAP} will ever be sold.`;
}

export interface LifetimeCheckoutInput {
  origin: string;
  returnPath: string;
  customerId: string;
  userId: string;
  priceId: string;
  integrationSuffix: string;
  /** Unix seconds; the place is held until then (LIFETIME_HOLD_MINUTES). */
  expiresAt: number;
}

/**
 * The Lifetime Baron's one-time Checkout Session. metadata.kind = 'lifetime'
 * is what the webhook keys on; the payment intent carries it too, so a
 * dispute can find its way back.
 */
export function lifetimeCheckoutParams(input: LifetimeCheckoutInput): Stripe.Checkout.SessionCreateParams {
  const icon = publicIconUrl(input.origin);
  const metadata = { kind: 'lifetime', user_id: input.userId, app: 'patternchess' };
  return {
    mode: 'payment',
    customer: input.customerId,
    client_reference_id: input.userId,
    metadata,
    payment_intent_data: { metadata },
    line_items: [{ price: input.priceId, quantity: 1 }],
    adaptive_pricing: { enabled: true },
    expires_at: input.expiresAt,
    success_url: `${input.origin}${withThanks(input.returnPath)}`,
    cancel_url: `${input.origin}${input.returnPath}`,
    integration_identifier: `patternchess_lifetime_${input.integrationSuffix}`,
    branding_settings: {
      ...CHECKOUT_BRANDING,
      ...(icon ? { icon: { type: 'url', url: icon } } : {}),
    },
    custom_text: {
      submit: { message: lifetimeSubmitMessage() },
      after_submit: { message: CHECKOUT_AFTER_SUBMIT_MESSAGE },
    },
  };
}

/** The supporter subscription's Checkout Session, branded as PatternChess. */
export function supporterCheckoutParams(input: CheckoutInput): Stripe.Checkout.SessionCreateParams {
  const icon = publicIconUrl(input.origin);
  return {
    mode: 'subscription',
    customer: input.customerId,
    client_reference_id: input.userId,
    metadata: { band: input.band ?? 'A' },
    line_items: [{ price: input.priceId, quantity: 1 }],
    subscription_data: { metadata: { user_id: input.userId, app: 'patternchess' } },
    // Shows the band's USD price in the customer's local currency; Stripe converts.
    adaptive_pricing: { enabled: true },
    success_url: `${input.origin}${withThanks(input.returnPath)}`,
    cancel_url: `${input.origin}${input.returnPath}`,
    integration_identifier: `patternchess_supporter_${input.integrationSuffix}`,
    branding_settings: {
      ...CHECKOUT_BRANDING,
      ...(icon ? { icon: { type: 'url', url: icon } } : {}),
    },
    custom_text: {
      submit: { message: checkoutSubmitMessage(input.plan, input.pricing) },
      after_submit: { message: CHECKOUT_AFTER_SUBMIT_MESSAGE },
    },
  };
}
