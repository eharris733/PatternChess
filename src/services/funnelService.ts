import { rpc } from '../lib/api';
import { getAnonId } from '../lib/anonId';
import { track as trackAnalytics } from '../lib/analytics';

// Anonymous landing-funnel events. Inserts are fire-and-forget and never throw
// — analytics must never break the page. `funnel.track` is a public RPC
// (functions/_shared/rpc/admin.ts) that validates and inserts one row; only the
// admin.* RPCs read it back. Bot filtering happens at read time (user-agent) plus the human-signal
// gating in useLandingView.
type FunnelType = 'landing_view' | 'demo_submit' | 'cta_click' | 'lead_return';

/**
 * PostHog names for the same events (2026-12-03): the D1 backfill
 * (scripts/posthog-backfill.mjs) uses these, so live and backfilled rows line
 * up in one funnel. Handles stay out of PostHog; only the platform goes along.
 */
const POSTHOG_NAME = {
  landing_view: 'landing_viewed',
  demo_submit: 'demo_submitted',
  cta_click: 'landing_cta_clicked',
  lead_return: 'lead_returned',
} as const;

async function track(type: FunnelType, fields: Record<string, unknown>): Promise<void> {
  trackAnalytics(POSTHOG_NAME[type], {
    platform: (fields.platform as string | undefined) ?? null,
    source: (fields.source as string | undefined) ?? null,
  });
  const anonId = getAnonId();
  if (!anonId) return;
  try {
    await rpc('funnel.track', {
      anon_id: anonId,
      type,
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      referrer: typeof document !== 'undefined' ? document.referrer || null : null,
      ...fields,
    });
  } catch {
    // swallow — never surface analytics failures to the user
  }
}

export function trackLandingView(): void {
  void track('landing_view', {});
}

export function trackDemoSubmit(platform: string, username: string): void {
  void track('demo_submit', { platform, username });
}

/** A sign-up / log-in click on the landing page; `source` names the section. */
export function trackCtaClick(source: string): void {
  void track('cta_click', { source });
}

/**
 * A visitor arrived through a win-back link (`?u=&p=&src=`) from the admin
 * outreach queue. Carries the handle so the admin view can tie it to the lead.
 */
export function trackLeadReturn(source: string, platform: string | null, username: string | null): void {
  void track('lead_return', { source, platform, username });
}
