/**
 * Arrivals from an email link (email v2, feature 14). The notifier Worker's
 * click redirect (`workers/notifier/src/links.ts`) sends players to
 * `<app path>?utm_source=email&utm_medium=email&utm_campaign=<kind>&utm_content=<link key>&ev=<sendId>`.
 * At boot we send one PostHog `email_open_app` event with the send id, the
 * email kind and the link key, then drop `ev` from the address bar (the utm
 * params stay for PostHog's own attribution), so a reload or a shared URL
 * never counts twice.
 */

import { captureEvent, type Props } from './analytics';

export const EMAIL_OPEN_EVENT = 'email_open_app';

export interface EmailVisit {
  sendId: number;
  /** utm_campaign: the email kind (daily_plan, weekly_report, …), null when absent. */
  kind: string | null;
  /** utm_content: the link key (train, drill, plan, …), null when absent. */
  link: string | null;
}

const SHORT = /^[a-z_]{1,32}$/;

/** The email visit in `search`, null when `ev` is missing or not a send id. */
export function readEmailVisit(search: string): EmailVisit | null {
  const params = new URLSearchParams(search);
  const ev = params.get('ev');
  if (!ev || !/^\d{1,15}$/.test(ev)) return null;
  const kind = params.get('utm_campaign');
  const link = params.get('utm_content');
  return {
    sendId: Number(ev),
    kind: kind && SHORT.test(kind) ? kind : null,
    link: link && SHORT.test(link) ? link : null,
  };
}

/** `href` without its `ev` param (path + remaining query + hash). */
export function withoutEv(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('ev');
  return url.pathname + url.search + url.hash;
}

/**
 * Boot: records an email visit and scrubs `ev`. Any `ev` value is removed,
 * valid or not. Safe to call more than once (the param is gone after the first).
 */
export function trackEmailVisit(
  win: Pick<Window, 'location' | 'history'> = window,
  capture: (event: string, props?: Props) => void = captureEvent,
): EmailVisit | null {
  const { search, href } = win.location;
  if (!new URLSearchParams(search).has('ev')) return null;
  const visit = readEmailVisit(search);
  if (visit) {
    capture(EMAIL_OPEN_EVENT, {
      send_id: visit.sendId,
      email_kind: visit.kind,
      email_link: visit.link,
      path: win.location.pathname,
    });
  }
  try {
    win.history.replaceState(win.history.state, '', withoutEv(href));
  } catch {
    // A sandboxed frame can refuse replaceState; the event is already sent.
  }
  return visit;
}
