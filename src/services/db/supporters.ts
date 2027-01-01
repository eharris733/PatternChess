import { rpc } from '../../lib/api';
import { DEFAULT_SUPPORTER_PLAN, type SupporterPlan } from '../../lib/supporterPricing';
import { BAND_PRICING, isPriceBand, type BandPricing, type PriceBand } from '../../lib/regionalPricing';

interface SupporterRow {
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  first_supported_at: string | null;
  /** End of a running supporter grant (the referral reward), if any. */
  grant_ends_at?: string | null;
  /** End of a running App Store subscription bought in the iOS app, if any. */
  apple_expires_at?: string | null;
}

/** The player's own `supporters` row (server-scoped to the session), mirrored from Stripe by the webhook. */
export interface SupporterStatus {
  status: string;
  /**
   * Perks on now: a subscription in active/trialing/past_due, or a running
   * supporter grant (functions/_shared/supporterGrants.ts hasSupporterPerks).
   */
  active: boolean;
  /** Perks from the subscription itself (what "Manage subscription" is about). */
  subscribed: boolean;
  /** End of the perks earned by inviting friends; null without a running grant. */
  grantEndsAt: Date | null;
  /** Ever subscribed; keeps the Early Supporter flair after lapsing. */
  early: boolean;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  firstSupportedAt: Date | null;
}

const PERK_STATUSES = new Set(['active', 'trialing', 'past_due']);

export async function getMySupporterStatus(): Promise<SupporterStatus | null> {
  const data = await rpc<SupporterRow | null>('supporters.mine');
  if (!data) return null;
  const subscribed = PERK_STATUSES.has(data.status);
  const grantEndsAt = data.grant_ends_at ? new Date(data.grant_ends_at) : null;
  const granted = grantEndsAt != null && grantEndsAt.getTime() > Date.now();
  // Bought in the iOS app: perks here too, managed in the App Store.
  const appleActive = !!data.apple_expires_at && new Date(data.apple_expires_at).getTime() > Date.now();
  return {
    status: data.status,
    active: subscribed || granted || appleActive,
    subscribed,
    grantEndsAt: granted ? grantEndsAt : null,
    early: data.first_supported_at != null,
    currentPeriodEnd: data.current_period_end ? new Date(data.current_period_end) : null,
    cancelAtPeriodEnd: data.cancel_at_period_end,
    firstSupportedAt: data.first_supported_at ? new Date(data.first_supported_at) : null,
  };
}

// Same-origin Pages Functions: the better-auth session cookie authenticates.
async function postStripe(path: 'checkout' | 'portal', payload?: Record<string, unknown>): Promise<CheckoutStart> {
  const res = await fetch(`/api/stripe/${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    ...(payload ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) } : {}),
  });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string; band?: unknown };
  if (res.status === 401) throw new Error('Sign in first.');
  if (!res.ok || !body.url) throw new Error(body.error ?? `HTTP ${res.status}`);
  return { url: body.url, band: isPriceBand(body.band) ? body.band : 'A' };
}

export interface CheckoutStart {
  url: string;
  /** The price band the session charges (src/lib/regionalPricing.ts). */
  band: PriceBand;
}

/** `?country=XX` on the page, passed on so test-key deployments can try a band (production ignores it). */
function countryOverride(): string | undefined {
  return new URLSearchParams(window.location.search).get('country') ?? undefined;
}

/** A Stripe Checkout page for the Baron subscription on `plan` (returns to the current page). */
export function createSupporterCheckout(plan: SupporterPlan = DEFAULT_SUPPORTER_PLAN): Promise<CheckoutStart> {
  // Back/cancel on Stripe returns to this page; success adds ?supporter=thanks
  // (SupporterThanksNotice). The server only keeps same-origin paths.
  return postStripe('checkout', { returnTo: window.location.pathname + window.location.search, plan, country: countryOverride() });
}

export interface SupporterPricingInfo {
  band: PriceBand;
  pricing: BandPricing;
}

/** The prices this visitor would pay (functions/api/stripe/pricing.ts). */
export async function getSupporterPricing(): Promise<SupporterPricingInfo> {
  const q = countryOverride();
  const res = await fetch(`/api/stripe/pricing${q ? `?country=${encodeURIComponent(q)}` : ''}`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { band?: unknown; pricing?: BandPricing };
  const band = isPriceBand(body.band) ? body.band : 'A';
  return {
    band,
    pricing: body.pricing ?? BAND_PRICING[band],
  };
}

/** URL of the Stripe Customer Portal (update card, cancel, invoices). */
export async function createSupporterPortal(): Promise<string> {
  return (await postStripe('portal')).url;
}

export interface AdminSupporter {
  userId: string;
  label: string;
  email: string | null;
  status: string;
  firstSupportedAt: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  betaInvitedAt: string | null;
}

/** Everyone who has ever subscribed (admin only), for thanks and the mobile-app beta. */
export async function getAdminSupporters(): Promise<AdminSupporter[]> {
  const data = await rpc<
    {
      user_id: string;
      label: string;
      email: string | null;
      status: string;
      first_supported_at: string;
      current_period_end: string | null;
      cancel_at_period_end: boolean;
      beta_invited_at: string | null;
    }[]
  >('admin.supporters');
  return (Array.isArray(data) ? data : []).map((r) => ({
    userId: r.user_id,
    label: r.label,
    email: r.email,
    status: r.status,
    firstSupportedAt: r.first_supported_at,
    currentPeriodEnd: r.current_period_end,
    cancelAtPeriodEnd: r.cancel_at_period_end,
    betaInvitedAt: r.beta_invited_at,
  }));
}

export interface ReferralSummary {
  /** Friends whose first positions earned you the reward (each is up to 3 months). */
  rewardsEarned: number;
  /** End of the perks those rewards give; null when none is running. */
  perksUntil: Date | null;
  /** Positions a friend trains to earn it (20). */
  positionsNeeded: number;
}

/** `referral.summary`: what the InviteCard shows about the referral reward. */
export async function getReferralSummary(): Promise<ReferralSummary> {
  const d = (await rpc<{ rewardsEarned?: number; perksUntil?: string | null; positionsNeeded?: number } | null>(
    'referral.summary',
  )) ?? {};
  return {
    rewardsEarned: Number(d.rewardsEarned ?? 0),
    perksUntil: d.perksUntil ? new Date(d.perksUntil) : null,
    positionsNeeded: Number(d.positionsNeeded ?? 20),
  };
}

/** A /path article body (functions/api/articles/[slug].ts): supporters only, null otherwise. */
export async function getSupporterContent(slug: string): Promise<string | null> {
  const res = await fetch(`/api/articles/${encodeURIComponent(slug)}`, { credentials: 'same-origin' });
  // 401 = signed out, 403 = not a supporter, 404 = no such article.
  if (res.status === 401 || res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { html?: string };
  return body.html ?? null;
}
