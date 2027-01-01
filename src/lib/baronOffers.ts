/**
 * The Baron launch offers (2026-12-29), pure and shared by the client (paywall,
 * /supporter) and the server (functions/_shared/baronOffers.ts):
 *
 * - Lifetime Baron: one payment of LIFETIME_PRICE_USD, Baron for as long as
 *   PatternChess runs, and only LIFETIME_CAP of them, ever. Same price in every
 *   price band (it is a scarce founder offer, not a regional plan).
 * - Founder seats: the first FOUNDER_SEATS Barons (any plan, web or App Store;
 *   referral grants don't count) get a call with a founder and a full diagnosis
 *   of their games, done by hand and ticked off on /analytics.
 *
 * Both counts are live and public (`baron.offers`), so the scarcity shown is
 * always the real number.
 */
export const LIFETIME_PRICE_USD = 250;
export const LIFETIME_CAP = 25;
export const FOUNDER_SEATS = 100;

/** How long a started Lifetime checkout holds its place (Stripe's shortest session). */
export const LIFETIME_HOLD_MINUTES = 30;

export interface BaronOffers {
  founderSeatsLeft: number;
  lifetimeLeft: number;
}

/** What to show before the first answer arrives: the full offer, never "sold out". */
export const OFFERS_FALLBACK: BaronOffers = { founderSeatsLeft: FOUNDER_SEATS, lifetimeLeft: LIFETIME_CAP };
