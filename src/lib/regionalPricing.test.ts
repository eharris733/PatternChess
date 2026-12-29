import { describe, expect, it } from 'vitest';
import {
  BAND_COUNTRIES,
  BAND_PRICING,
  annualSavingPct,
  bandForCountry,
  defaultPlanForBand,
  formatUsd,
  isPriceBand,
  priceEnvName,
} from './regionalPricing';
import { SUPPORTER_PRICING } from './supporterPricing';

describe('regional pricing', () => {
  it('maps countries to bands, case-insensitively, defaulting to A', () => {
    expect(bandForCountry('IN')).toBe('D');
    expect(bandForCountry('pk')).toBe('D');
    expect(bandForCountry('VN')).toBe('C');
    expect(bandForCountry('br')).toBe('B');
    expect(bandForCountry('US')).toBe('A');
    expect(bandForCountry('GB')).toBe('A');
    expect(bandForCountry(null)).toBe('A');
    expect(bandForCountry('')).toBe('A');
    expect(bandForCountry('XX')).toBe('A');
  });

  it('lists each country once, as a two-letter code', () => {
    const all = [...BAND_COUNTRIES.B, ...BAND_COUNTRIES.C, ...BAND_COUNTRIES.D];
    expect(new Set(all).size).toBe(all.length);
    for (const c of all) expect(c).toMatch(/^[A-Z]{2}$/);
  });

  it('band A is the standard price and lower bands are cheaper', () => {
    expect(BAND_PRICING.A).toBe(SUPPORTER_PRICING);
    expect(BAND_PRICING.B.monthly.perMonth).toBeLessThan(BAND_PRICING.A.monthly.perMonth);
    expect(BAND_PRICING.C.monthly.perMonth).toBeLessThan(BAND_PRICING.B.monthly.perMonth);
    expect(BAND_PRICING.B.annual.perYear).toBeLessThan(BAND_PRICING.A.annual.perYear);
    expect(BAND_PRICING.C.annual.perYear).toBeLessThan(BAND_PRICING.B.annual.perYear);
    expect(BAND_PRICING.D.monthly.perMonth).toBeLessThan(BAND_PRICING.C.monthly.perMonth);
    expect(BAND_PRICING.D.annual.perYear).toBeLessThan(BAND_PRICING.C.annual.perYear);
    for (const p of Object.values(BAND_PRICING)) {
      expect(p.annual.perYear).toBe(p.annual.perMonth * 12);
      expect(annualSavingPct(p)).toBeGreaterThan(0);
    }
  });

  it('names the price env var per plan and band', () => {
    expect(priceEnvName('annual', 'A')).toBe('STRIPE_PRICE_ID_ANNUAL');
    expect(priceEnvName('monthly', 'A')).toBe('STRIPE_PRICE_ID_MONTHLY');
    expect(priceEnvName('annual', 'C')).toBe('STRIPE_PRICE_ID_ANNUAL_C');
    expect(priceEnvName('monthly', 'B')).toBe('STRIPE_PRICE_ID_MONTHLY_B');
    expect(priceEnvName('annual', 'D')).toBe('STRIPE_PRICE_ID_ANNUAL_D');
  });

  it('starts band D on annual and every other band on monthly', () => {
    expect(defaultPlanForBand('D')).toBe('annual');
    for (const b of ['A', 'B', 'C'] as const) expect(defaultPlanForBand(b)).toBe('monthly');
    expect(isPriceBand('D')).toBe(true);
    expect(isPriceBand('E')).toBe(false);
  });

  it('prints whole dollars plainly and cents with two digits', () => {
    expect(formatUsd(5)).toBe('5');
    expect(formatUsd(1.5)).toBe('1.50');
    expect(formatUsd(BAND_PRICING.D.annual.perMonth)).toBe('1.50');
  });
});
