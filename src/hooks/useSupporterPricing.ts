import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabaseService } from '../services/supabaseService';
import { BAND_PRICING, defaultPlanForBand } from '../lib/regionalPricing';
import type { CheckoutPlan } from '../lib/supporterPricing';
import type { SupporterPricingInfo } from '../services/db/supporters';

/** What a checkout charges before the server answers: band A. */
export const DEFAULT_PRICING_INFO: SupporterPricingInfo = { band: 'A', pricing: BAND_PRICING.A };

/**
 * The Baron prices this visitor would pay (their country's band). Shows band
 * A until the server answers, and on any error; `ready` says the band is the
 * server's (use it before logging the band).
 * Never persisted: the band depends on where you are right now.
 */
export function useSupporterPricing(): SupporterPricingInfo & { ready: boolean } {
  const q = useQuery({
    queryKey: ['supporterPricing', typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('country')],
    queryFn: () => supabaseService.getSupporterPricing(),
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });
  return { ...(q.data ?? DEFAULT_PRICING_INFO), ready: q.isFetched };
}

/**
 * The plan picker's value: the player's pick, else their band's default
 * (`defaultPlanForBand`: annual in band D, monthly elsewhere; Lifetime only when picked), so the default
 * follows the band once the server answers.
 */
export function usePlanChoice(initial?: CheckoutPlan | null): [CheckoutPlan, (plan: CheckoutPlan) => void] {
  const { band } = useSupporterPricing();
  const [picked, setPicked] = useState<CheckoutPlan | null>(initial ?? null);
  return [picked ?? defaultPlanForBand(band), setPicked];
}
