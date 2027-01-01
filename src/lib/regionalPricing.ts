/**
 * Regional Baron prices (2026-12-29). Players in lower cost-of-living
 * countries get a lower price band, picked on the server from Cloudflare's
 * country (`request.cf.country`), never from anything the client sends.
 * Stripe Adaptive Pricing then shows the band's USD price in the local
 * currency at checkout. Band A is SUPPORTER_PRICING (src/lib/supporterPricing.ts).
 *
 * Pure and shared by the client (prices on the plan picker) and the server
 * (functions/api/stripe/{checkout,pricing}.ts picks the Stripe price per band).
 * A band whose Stripe prices aren't configured falls back to band A, so a
 * deployment without them never shows a price it can't charge.
 */
import { DEFAULT_SUPPORTER_PLAN, SUPPORTER_PRICING, type SupporterPlan } from './supporterPricing';

export type PriceBand = 'A' | 'B' | 'C' | 'D';

/** Every band, cheapest last. Loop over this, never a hand-written list (one missed band D once). */
export const PRICE_BANDS: readonly PriceBand[] = ['A', 'B', 'C', 'D'];

export interface BandPricing {
  annual: { perMonth: number; perYear: number };
  monthly: { perMonth: number };
}

/**
 * About 40% off (B), 60% off (C) and 75% off (D, about the US-to-India price
 * level, roughly 2x a local music-streaming plan).
 */
export const BAND_PRICING: Record<PriceBand, BandPricing> = {
  A: SUPPORTER_PRICING,
  B: { annual: { perMonth: 3, perYear: 36 }, monthly: { perMonth: 7 } },
  C: { annual: { perMonth: 2, perYear: 24 }, monthly: { perMonth: 5 } },
  D: { annual: { perMonth: 1.5, perYear: 18 }, monthly: { perMonth: 3 } },
};

/** ISO 3166-1 alpha-2 codes per discounted band; every other country is band A. */
export const BAND_COUNTRIES: Record<Exclude<PriceBand, 'A'>, readonly string[]> = {
  B: [
    'AL', 'AR', 'BA', 'BG', 'BR', 'CL', 'CN', 'CO', 'CR', 'DO', 'EC', 'GE', 'GT', 'HU', 'JM', 'KZ',
    'LB', 'ME', 'MK', 'MX', 'MY', 'PA', 'PE', 'PL', 'PY', 'RO', 'RS', 'TH', 'TR', 'UY', 'ZA',
  ],
  C: [
    'BO', 'DZ', 'ET', 'GH', 'HN', 'ID', 'KG', 'LK', 'MA', 'MD', 'MM', 'NI', 'NP', 'PH', 'SV', 'TJ',
    'TN', 'TZ', 'UA', 'UG', 'UZ', 'VE', 'VN', 'ZM', 'ZW',
  ],
  D: ['BD', 'EG', 'IN', 'KE', 'NG', 'PK'],
};

/**
 * The plan a band starts on. Band D defaults to annual: Stripe can't take UPI
 * on a cross-border subscription, and recurring charges on Indian cards need
 * an RBI e-mandate and often fail, so one charge a year beats twelve.
 */
export function defaultPlanForBand(band: PriceBand): SupporterPlan {
  return band === 'D' ? 'annual' : DEFAULT_SUPPORTER_PLAN;
}

/** A USD amount for copy: whole dollars stay whole ("5"), cents get two digits ("1.50"). */
export function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

const COUNTRY_BAND = new Map<string, PriceBand>(
  (Object.entries(BAND_COUNTRIES) as [PriceBand, readonly string[]][]).flatMap(([band, codes]) =>
    codes.map((code) => [code, band] as const),
  ),
);

/** The band for a country code (case-insensitive); unknown or missing → A. */
export function bandForCountry(country: string | null | undefined): PriceBand {
  if (!country) return 'A';
  return COUNTRY_BAND.get(country.trim().toUpperCase()) ?? 'A';
}

export function isPriceBand(v: unknown): v is PriceBand {
  return v === 'A' || v === 'B' || v === 'C' || v === 'D';
}

/** Annual's saving over twelve monthly payments in this band, whole percent. */
export function annualSavingPct(pricing: BandPricing): number {
  return Math.round((1 - pricing.annual.perYear / (pricing.monthly.perMonth * 12)) * 100);
}

/** The env var holding a band's Stripe price for a plan (band A keeps the original names). */
export function priceEnvName(plan: SupporterPlan, band: PriceBand): string {
  const base = plan === 'annual' ? 'STRIPE_PRICE_ID_ANNUAL' : 'STRIPE_PRICE_ID_MONTHLY';
  return band === 'A' ? base : `${base}_${band}`;
}
