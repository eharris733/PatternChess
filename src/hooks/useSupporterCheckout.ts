import { useState } from 'react';
import { supabaseService } from '../services/supabaseService';
import { DEFAULT_SUPPORTER_PLAN, type CheckoutPlan } from '../lib/supporterPricing';
import { useQueryClient } from '@tanstack/react-query';
import { currentT } from '../i18n/useT';
import { track } from '../lib/analytics';

/** Sends the player to Stripe Checkout (subscribe) or the Customer Portal (manage). */
export function useSupporterCheckout() {
  const [pending, setPending] = useState<'checkout' | 'portal' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const go = async (kind: 'checkout' | 'portal', plan: CheckoutPlan = DEFAULT_SUPPORTER_PLAN, source?: string) => {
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
      const code = err instanceof Error ? err.message : '';
      const t = currentT();
      // The last Lifetime place went while the page was open: show the real count.
      if (code === 'sold_out') void queryClient.invalidateQueries({ queryKey: ['baronOffers'] });
      setError(
        code === 'already_supporter'
          ? t('supporterCheckout.already')
          : code === 'sold_out'
            ? t('supporterCheckout.soldOut')
            : t('supporterCheckout.failed'),
      );
      setPending(null);
    }
  };

  return {
    pending,
    error,
    /** Monthly (DEFAULT_SUPPORTER_PLAN) unless a plan is given. */
    /** `source` names the button in analytics (e.g. 'complete_screen'). */
    checkout: (plan: CheckoutPlan = DEFAULT_SUPPORTER_PLAN, source?: string) => void go('checkout', plan, source),
    manage: () => void go('portal'),
  };
}
