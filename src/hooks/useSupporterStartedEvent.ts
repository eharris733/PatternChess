import { useEffect } from 'react';
import { useAuth } from '../auth/useAuth';
import { track, setPersonProps } from '../lib/analytics';
import { useSupporter } from './useSupporter';

const SEEN_PREFIX = 'pc:supporter-started:';
/** Last `paying` value sent per account this page load, so refetches don't resend it. */
let sentPaying: string | null = null;

/**
 * Tells PostHog when an account becomes a paying supporter: one
 * `supporter_started` event per account per browser, stamped with the real
 * payment time (`firstSupportedAt`) so it lands in the right sign-up cohort
 * even when the app learns about it later. It is the last step of the upgrade
 * funnel ("paid within 14 days of sign-up"). Referral grants are free months,
 * never a payment, so they don't count. Also keeps the `paying` person
 * property current for breakdowns. Mounted once, in AppShell.
 */
export function useSupporterStartedEvent(): void {
  const { user } = useAuth();
  const { status } = useSupporter();
  const uid = user?.id ?? null;
  const stripe = !!status?.subscribed;
  const apple = !!status?.appleActive;
  const paidAt = status?.firstSupportedAt ?? null;

  useEffect(() => {
    if (!uid || !status) return;
    const paying = stripe || apple;
    const tag = `${uid}:${paying}`;
    if (sentPaying !== tag) {
      sentPaying = tag;
      setPersonProps({ paying });
    }
    if (!paying) return;
    const key = SEEN_PREFIX + uid;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      return;
    }
    const at = stripe && paidAt ? paidAt : new Date();
    track('supporter_started', { source: stripe ? 'stripe' : 'apple' }, { timestamp: at });
  }, [uid, status, stripe, apple, paidAt]);
}
