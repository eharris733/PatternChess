// The email rules engine: which email (if any) each player gets this hour.
// A TypeScript port of the Postgres email_candidates() function (Supabase
// migration 20261122120000), split into one module per kind. The SQL side
// (facts/) only gathers per-player facts; every decision lives here, pure,
// so rules.test.ts covers each rule.
//
// Order (the first rule that applies wins):
//   confirm         a typed-in contact address is unconfirmed: send the
//                   confirmation at most every 23 h; nothing else goes out.
//   (no address)    nothing (Lichess sign-ins without a contact address).
//   ANY_HOUR_RULES  welcome
//   -- below here only at the player's send hour (sendHour.ts), and never
//   -- within 20 h of the previous (non-confirm) email --
//   SEND_HOUR_RULES ready, milestone, weekly_report, streak_saved,
//                   streak_at_risk, lesson_open, winback, daily_plan
//   milestone, streak_saved, lesson_open and winback read their decision
//   facts from ctx.extras (facts/index.ts DECISION_LOADERS) and stay silent
//   without them; daily_plan skips players win-back owns (isLapsed).
//
// Dedupe keys (email_sends' unique (user_id, dedupe_key)) make an
// overlapping run (cron + /admin/run, a re-delivered cron) a no-op: welcome
// and ready carry 'welcome' / 'ready', confirm `confirm:<local date>`, the
// once-only kinds their own key, and every other send-hour kind
// (weekly_report, streak_at_risk, daily_plan) `day:<local date>` (dayDedupeKey).
// A day key never blocks a legitimate send: send-hour emails are 20 h apart,
// so two land on one local day only if the send hour moves from the day's
// first hours to its last (the second then waits a day); welcome, ready and
// the once-only kinds use their own keys.
//
// Content rules (what goes inside an email, not which one is sent):
//   events near you  weekly_report only, and only for a region the player
//                    saved (profiles.events_country / events_state); see eventsRegionFor.

import { EVENT_COUNTRY } from '../eventCountries';
import type { CandidateFacts } from '../facts/types';
import type { EmailKind } from '../templates/types';
import { isUsStateCode } from '../usStates';
import { confirmPending, confirmRule } from './confirm';
import { dailyPlanRule } from './daily_plan';
import { lessonOpenRule } from './lesson_open';
import { milestoneRule } from './milestone';
import { readyRule } from './ready';
import { isSendHour } from './sendHour';
import { streakAtRiskRule } from './streak_at_risk';
import { streakSavedRule } from './streak_saved';
import { HOUR, localTime, newerThan } from './time';
import type { Decision, DecisionExtras, Rule, RuleContext, RuleHit } from './types';
import { weeklyReportRule } from './weekly_report';
import { welcomeRule } from './welcome';
import { winbackRule } from './winback';

/** Reminder kinds: they count toward "unanswered" and the reminder spacing. */
export const REMINDER_KINDS = ['ready', 'reminder', 'daily_plan', 'streak_at_risk'] as const;
export const REPORT_KINDS = ['report', 'weekly_report'] as const;

/** Lichess sign-ins get this placeholder in better-auth's `user.email`: no address. */
export const PLACEHOLDER_EMAIL_DOMAIN = '@lichess.invalid';
/** Landing guests (anonymous accounts, 2026-12-03): never an address either. */
export const GUEST_EMAIL_DOMAIN = '@guest.invalid';

export function realEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const lower = email.toLowerCase();
  return lower.endsWith(PLACEHOLDER_EMAIL_DOMAIN) || lower.endsWith(GUEST_EMAIL_DOMAIN) ? null : email;
}

export function firstNameOf(f: Pick<CandidateFacts, 'display_name' | 'lichess_username' | 'chesscom_username'>): string | null {
  const first = f.display_name == null ? null : f.display_name.split(' ')[0] || null;
  return first ?? f.lichess_username ?? f.chesscom_username ?? null;
}

/** Rules that may fire at any hour (after the confirm/address gates). */
export const ANY_HOUR_RULES: readonly Rule[] = [welcomeRule];

/** Rules that fire only at the send hour, 20 h after the previous email. */
export const SEND_HOUR_RULES: readonly Rule[] = [
  readyRule,
  milestoneRule,
  weeklyReportRule,
  streakSavedRule,
  streakAtRiskRule,
  lessonOpenRule,
  winbackRule,
  dailyPlanRule,
];

/** The per-player view every rule reads. */
export function ruleContext(f: CandidateFacts, nowDate: Date, extras: DecisionExtras = {}): RuleContext {
  const local = localTime(nowDate, f.timezone);
  const sendTo = f.contact_email != null ? (f.contact_email_verified_at != null ? f.contact_email : null) : realEmail(f.auth_email);
  const streak = f.last_drill_local_date === local.today || f.last_drill_local_date === local.yesterday ? f.current_streak_days : 0;
  return {
    f,
    now: nowDate.getTime(),
    local,
    sendTo,
    streak,
    unanswered: Number(f.unanswered) || 0,
    remindersOn: f.email_reminders !== 'off',
    extras,
  };
}

function firstHit(rules: readonly Rule[], ctx: RuleContext): RuleHit | null {
  for (const rule of rules) {
    const hit = rule.check(ctx);
    if (hit) return hit;
  }
  return null;
}

/** Key prefix of the per-local-day dedupe keys (left out of ctx.extras.sentKeys). */
export const DAY_KEY_PREFIX = 'day:';

/** The dedupe key of a send-hour email without a once-only key of its own: one per local day. */
export function dayDedupeKey(localToday: string): string {
  return `${DAY_KEY_PREFIX}${localToday}`;
}

/** The hit for this hour, before addressing (null = nothing). */
export function decideHit(ctx: RuleContext): RuleHit | null {
  if (confirmPending(ctx)) return confirmRule.check(ctx);
  if (ctx.sendTo == null) return null;
  const anyHour = firstHit(ANY_HOUR_RULES, ctx);
  if (anyHour) return anyHour;
  if (!isSendHour(ctx)) return null;
  if (ctx.f.last_any != null && newerThan(ctx.f.last_any, ctx.now, 20 * HOUR)) return null;
  const hit = firstHit(SEND_HOUR_RULES, ctx);
  return hit && !hit.dedupeKey ? { ...hit, dedupeKey: dayDedupeKey(ctx.local.today) } : hit;
}

export function decide(f: CandidateFacts, nowDate: Date, extras: DecisionExtras = {}): Decision {
  const ctx = ruleContext(f, nowDate, extras);
  const hit = decideHit(ctx);
  const kind = hit?.kind ?? null;
  return {
    kind,
    to_email: kind === 'confirm' ? f.contact_email : (ctx.sendTo ?? f.contact_email),
    local: ctx.local,
    streak: ctx.streak,
    firstName: firstNameOf(f),
    dedupeKey: hit?.dedupeKey ?? null,
    meta: hit?.meta ?? null,
  };
}

/**
 * The region whose OTB tournaments the email lists under "Events near you"
 * (events.ts RegionKey: `US-MA` or a country code): weekly reports only, and
 * only a place the player picked themselves (the app's location guess is
 * never saved). A lone events_state (from before countries) means the US.
 * Null = no section.
 */
export function eventsRegionFor(
  kind: EmailKind | null,
  f: Pick<CandidateFacts, 'events_state' | 'events_country'>,
): string | null {
  if (kind !== 'weekly_report') return null;
  const country = f.events_country;
  if (country && country !== 'US') return EVENT_COUNTRY[country] ? country : null;
  return isUsStateCode(f.events_state) ? `US-${f.events_state}` : null;
}
