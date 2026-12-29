import { BAND_PRICING, bandForCountry } from '../../../src/lib/regionalPricing';
import { effectiveBand, json, pricingCountry, type StripeEnv } from '../../_shared/supporters';

/**
 * GET → { band, pricing }: the Baron prices this visitor would be charged, the
 * band of their country (src/lib/regionalPricing.ts), falling back to A when
 * the band's Stripe prices aren't configured. Public, so the signed-out
 * /supporter page shows the right price too. `?country=XX` overrides the
 * location only with Stripe test keys.
 */
export const onRequestGet: PagesFunction<StripeEnv> = async ({ request, env }) => {
  const override = new URL(request.url).searchParams.get('country') ?? undefined;
  const band = effectiveBand(env, bandForCountry(pricingCountry(request, env, override)));
  return json({ band, pricing: BAND_PRICING[band] });
};
