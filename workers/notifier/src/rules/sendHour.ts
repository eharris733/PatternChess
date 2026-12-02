// When reminder-hour emails go out, in the player's local time:
//   - email_hour_source = 'user' (picked in /profile or on the Worker's
//     /settings page): always profiles.email_hour.
//   - otherwise ('default', 'auto'): the hour learned from when the player
//     actually trains (feature 8, facts/sendHour.ts, ctx.extras.sendHour),
//     else profiles.email_hour (18 by default, or the last persisted
//     learned hour).
// isSendHour is the only place the rules ask "is it time". Day-based rules
// (weekly_report on local Sunday) still use the local date, so a learned
// hour moves the time of day, never the day.

import type { RuleContext } from './types';

export function sendHourFor(ctx: Pick<RuleContext, 'f' | 'extras'>): number {
  if (ctx.f.email_hour_source === 'user') return ctx.f.email_hour;
  return ctx.extras.sendHour?.learnedHour ?? ctx.f.email_hour;
}

/** True during the player's send hour. */
export function isSendHour(ctx: Pick<RuleContext, 'f' | 'extras' | 'local'>): boolean {
  return ctx.local.hour === Number(sendHourFor(ctx));
}
