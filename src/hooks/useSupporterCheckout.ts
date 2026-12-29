import { useState } from 'react';
import { supabaseService } from '../services/supabaseService';
import { DEFAULT_SUPPORTER_PLAN, type SupporterPlan } from '../lib/supporterPricing';
import { track } from '../lib/analytics';

/** Sends the player to Stripe Checkout (subscribe) or the Customer Portal (manage). */
export function useSupporterCheckout() {
  const [pending, setPending] = useState<'checkout' | 'portal' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const go = async (kind: 'checkout' | 'portal', plan: SupporterPlan = DEFAULT_SUPPORTER_PLAN, source?: string) => {
    setPending(kind);
    setError(null);
    try {
      let url: string;
      if (kind === 'checkout') {
        const start = await supabaseService.createSupporterCheckout(plan);
        track('supporter_checkout_started', { plan, band: start.band, ...(source ? { source } : {}) });
        url = start.url;
      } else {
        url = await supabaseService.createSupporterPortal();
      }
      window.location.assign(url);
    } catch (err) {
      console.warn(`[supporter] ${kind} failed`, err);
      setError(
        err instanceof Error && err.message === 'already_supporter'
          ? "You're already a Baron. Thank you!"
          : "Couldn't reach the payment page. Try again in a moment.",
      );
      setPending(null);
    }
  };

  return {
    pending,
    error,
    /** Monthly (DEFAULT_SUPPORTER_PLAN) unless a plan is given. */
    /** `source` names the button in analytics (e.g. 'complete_screen'). */
    checkout: (plan: SupporterPlan = DEFAULT_SUPPORTER_PLAN, source?: string) => void go('checkout', plan, source),
    manage: () => void go('portal'),
  };
}
