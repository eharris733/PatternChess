// confirm: a typed-in contact address is unconfirmed. Send the confirmation
// at most every 23 h; while it is pending nothing else goes out (decide()
// stops here whether or not this fires). Dedupe key `confirm:<local date>`
// (confirmDedupeKey): overlapping runs can't send two in one hour. With the
// 23 h rule two hourly confirms share a local day only when the first went
// out in the day's first hour and the next falls due in its last; the key
// then moves the second to the next day's first hour, which is harmless. The Pages-triggered sends
// (index.ts sendConfirmNow: save, resend) carry no key.
import { HOUR, nullOrOlderThan } from './time';
import type { Rule, RuleContext } from './types';

/** The hourly confirm's key: one per local day. */
export function confirmDedupeKey(localToday: string): string {
  return `confirm:${localToday}`;
}

export function confirmPending(ctx: Pick<RuleContext, 'f'>): boolean {
  return ctx.f.contact_email != null && ctx.f.contact_email_verified_at == null;
}

export const confirmRule: Rule = {
  kind: 'confirm',
  check: (ctx) =>
    nullOrOlderThan(ctx.f.last_confirm, ctx.now, 23 * HOUR) ? { kind: 'confirm', dedupeKey: confirmDedupeKey(ctx.local.today) } : null,
};
