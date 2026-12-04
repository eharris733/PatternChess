// The Supporter thank-you (2026-12-04): a personal note from Elliot to
// everyone who becomes a Supporter, with an open invitation to reply with
// anything they'd add or change. Sent once per player, ever.
//
// Triggers:
//   - right away: the Pages project calls `sendSupporterThanks(userId)` over
//     the NOTIFIER service binding after the Stripe webhook syncs a
//     subscription with perks, and after an App Store purchase verifies
//     (functions/_shared/supporterThanks.ts);
//   - the hourly run (sweepSupporterThanks) picks up anyone the immediate
//     call missed (binding down, a failed send).
//
// Who: a player whose Stripe subscription has perks (PERK_STATUSES) and
// first_supported_at within THANKS_WINDOW_DAYS, or who has a running App
// Store subscription first seen within the window. The window keeps players
// who subscribed before this email existed from getting it out of the blue
// at their next renewal; /admin/supporter-thanks?force=1 thanks one of them
// by hand. Referral and comp grants are gifts, not subscriptions: no email.
//
// Address: a confirmed contact address, else the verified sign-in address
// (an unconfirmed contact address is skipped, never mailed). It goes out whatever the reminder settings say
// (it acknowledges a purchase), but never to a player who used one-click
// unsubscribe.
//
// Once-only: the supporter_thanks row (0022) is claimed before sending and
// deleted only when delivery fails. It never touches email_sends, so it
// doesn't delay or count toward the reminder emails. SEND_MODE applies.

import { all, first, run } from './db';
import { supporterThanksCopy } from './copy/supporter_thanks';
import { devMailboxOn } from './devMailbox';
import { buildLinks, isUuid, mayReceive, parseRecipients } from './outbox';
import { firstNameOf, realEmail } from './rules/index';
import { bases, deliverEmail, type SendEnv } from './send';
import { esc, hi } from './templates/format';
import type { Block } from './templates/blocks';
import { layout } from './templates/layout';
import { isLocale, type EmailData, type EmailLinks, type Locale, type RenderedEmail } from './templates/types';

export const THANKS_WINDOW_DAYS = 7;
/** functions/_shared/supporters.ts PERK_STATUSES. */
const PERK_STATUSES = "'active', 'trialing', 'past_due'";
/** Most thank-yous the hourly sweep sends in one run. */
const SWEEP_LIMIT = 25;
const DAY_MS = 86_400_000;

export type ThanksSource = 'stripe' | 'apple';

export interface ThanksEnv extends SendEnv {
  SEND_MODE: string;
  TEST_RECIPIENTS: string;
}

interface ThanksFacts {
  user_id: string;
  display_name: string | null;
  lichess_username: string | null;
  chesscom_username: string | null;
  locale: string | null;
  email_unsub_token: string;
  contact_email: string | null;
  contact_email_verified_at: string | null;
  email_unsubscribed_at: string | null;
  auth_email: string | null;
  stripe_since: string | null;
  apple_since: string | null;
  thanked: number;
}

const FACTS_SQL = `
SELECT p.id AS user_id, p.display_name, p.lichess_username, p.chesscom_username, p.locale,
       p.email_unsub_token, p.contact_email, p.contact_email_verified_at, p.email_unsubscribed_at,
       CASE WHEN u.emailVerified = 1 THEN nullif(u.email, '') END AS auth_email,
       (SELECT s.first_supported_at FROM supporters s
         WHERE s.user_id = p.id AND s.status IN (${PERK_STATUSES})) AS stripe_since,
       (SELECT min(a.created_at) FROM apple_subscriptions a
         WHERE a.user_id = p.id AND a.revoked_at IS NULL AND a.expires_at > ?1) AS apple_since,
       EXISTS (SELECT 1 FROM supporter_thanks t WHERE t.user_id = p.id) AS thanked
FROM profiles p
JOIN "user" u ON u.id = p.id
WHERE p.id = ?2`;

export type ThanksReason =
  | 'bad_user'
  | 'no_user'
  | 'already_thanked'
  | 'not_a_new_supporter'
  | 'no_address'
  | 'unsubscribed'
  | 'test_mode';

export type ThanksOutcome =
  | { sent: true; to: string; source: ThanksSource; subject: string; messageId: string | null }
  | { sent: false; reason: ThanksReason }
  | { sent: false; reason: 'dry_run'; to: string; source: ThanksSource; subject: string };

export interface ThanksOptions {
  now?: Date;
  /** Skip the THANKS_WINDOW_DAYS check (admin: thank someone who subscribed earlier). Still once only. */
  force?: boolean;
  dryRun?: boolean;
}

/** What made this player a Supporter, if it counts for the thank-you now. */
export function thanksSource(
  f: Pick<ThanksFacts, 'stripe_since' | 'apple_since'>,
  now: Date,
  force = false,
): ThanksSource | null {
  const since = now.getTime() - THANKS_WINDOW_DAYS * DAY_MS;
  const recent = (iso: string | null) => iso != null && (force || Date.parse(iso) >= since);
  if (recent(f.stripe_since)) return 'stripe';
  if (recent(f.apple_since)) return 'apple';
  return null;
}

export interface ThanksRenderInput {
  firstName: string | null;
  locale: Locale;
  source: ThanksSource;
}

/** The email itself: the plain, founder-style layout with Reply-To kept. */
export function renderSupporterThanks(input: ThanksRenderInput, links: EmailLinks): RenderedEmail {
  const { copy, locale } = supporterThanksCopy(input.locale);
  const d: EmailData = {
    firstName: input.firstName,
    streak: 0,
    streakFreezes: 0,
    last7: [],
    dueNow: 0,
    positionsGoal: 0,
    gamesGoal: 0,
    freshBlunders: 0,
    communityElo: 0,
    locale,
    localDow: 1,
    variantSeed: '',
  };
  const blocks: Block[] = [
    { kind: 'p', html: hi(d) },
    { kind: 'p', html: esc(copy.thanks) },
    { kind: 'p', html: esc(copy.unlocked) },
    { kind: 'p', html: esc(copy.reply) },
  ];
  if (input.source === 'stripe') {
    blocks.push({ kind: 'p', html: esc(copy.manageStripe) });
    blocks.push({ kind: 'cta', label: copy.manageCta, href: links.app('profile', '/profile#supporter') });
  } else {
    blocks.push({ kind: 'p', html: esc(copy.manageApple) });
  }
  return layout(
    { subject: copy.subject, preheader: copy.preheader, label: copy.subject, style: 'plain', footerWhy: copy.footerWhy, blocks },
    d,
    links,
  );
}

/** Sends the thank-you to one player if they're owed it (see the header for the rules). */
export async function sendSupporterThanks(env: ThanksEnv, userId: string, opts: ThanksOptions = {}): Promise<ThanksOutcome> {
  const now = opts.now ?? new Date();
  if (!isUuid(userId)) return { sent: false, reason: 'bad_user' };
  const f = await first<ThanksFacts>(env.DB, FACTS_SQL, [now.toISOString(), userId.toLowerCase()]);
  if (!f) return { sent: false, reason: 'no_user' };
  if (f.thanked) return { sent: false, reason: 'already_thanked' };
  const source = thanksSource(f, now, opts.force);
  if (!source) return { sent: false, reason: 'not_a_new_supporter' };
  const to = f.contact_email != null ? (f.contact_email_verified_at != null ? f.contact_email : realEmail(f.auth_email)) : realEmail(f.auth_email);
  if (!to) return { sent: false, reason: 'no_address' };
  if (f.email_unsubscribed_at) return { sent: false, reason: 'unsubscribed' };
  if (!devMailboxOn(env) && !mayReceive(env.SEND_MODE, parseRecipients(env.TEST_RECIPIENTS), to)) {
    return { sent: false, reason: 'test_mode' };
  }

  const links = buildLinks(bases(env), 'supporter_thanks', f.email_unsub_token);
  const email = renderSupporterThanks(
    { firstName: firstNameOf(f), locale: isLocale(f.locale) ? f.locale : 'en', source },
    links,
  );
  if (opts.dryRun) return { sent: false, reason: 'dry_run', to, source, subject: email.subject };

  // Claim first: a second trigger (webhook retries, the hourly sweep) finds the row and stops.
  const claim = await run(
    env.DB,
    `INSERT INTO supporter_thanks (user_id, source, to_email, sent_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO NOTHING`,
    [f.user_id, source, to, now.toISOString()],
  );
  if (!claim.changes) return { sent: false, reason: 'already_thanked' };

  let messageId: string | null;
  try {
    messageId = await deliverEmail(env, 'supporter_thanks', to, email, links);
  } catch (err) {
    // Nothing went out: release the claim so the next trigger retries.
    await run(env.DB, 'DELETE FROM supporter_thanks WHERE user_id = ?', [f.user_id]).catch((e) =>
      console.error('[notifier] could not release a failed supporter thank-you', e),
    );
    throw err;
  }
  await run(env.DB, 'UPDATE supporter_thanks SET provider_id = ? WHERE user_id = ?', [messageId, f.user_id]).catch((e) =>
    console.error('[notifier] supporter thank-you sent but provider id not saved', e),
  );
  return { sent: true, to, source, subject: email.subject, messageId };
}

/** Players owed a thank-you: new Supporters (either store) with no supporter_thanks row. */
export async function pendingThanks(db: D1Database, now: Date, limit = SWEEP_LIMIT): Promise<string[]> {
  const since = new Date(now.getTime() - THANKS_WINDOW_DAYS * DAY_MS).toISOString();
  const rows = await all<{ user_id: string }>(
    db,
    `SELECT c.user_id FROM (
       SELECT s.user_id FROM supporters s
        WHERE s.status IN (${PERK_STATUSES}) AND s.first_supported_at >= ?1
       UNION
       SELECT a.user_id FROM apple_subscriptions a
        WHERE a.revoked_at IS NULL AND a.expires_at > ?2 AND a.created_at >= ?1
     ) c
     WHERE NOT EXISTS (SELECT 1 FROM supporter_thanks t WHERE t.user_id = c.user_id)
     ORDER BY c.user_id
     LIMIT ?3`,
    [since, now.toISOString(), limit],
  );
  return rows.map((r) => r.user_id);
}

export interface SweepSummary {
  sent: number;
  skipped: Array<{ reason: string }>;
  failed: string[];
}

/** The hourly safety net: thank everyone the immediate call missed. */
export async function sweepSupporterThanks(env: ThanksEnv, now: Date): Promise<SweepSummary> {
  const summary: SweepSummary = { sent: 0, skipped: [], failed: [] };
  for (const userId of await pendingThanks(env.DB, now)) {
    try {
      const out = await sendSupporterThanks(env, userId, { now });
      if (out.sent) summary.sent++;
      else summary.skipped.push({ reason: out.reason });
    } catch (err) {
      summary.failed.push(err instanceof Error ? err.message : String(err));
    }
  }
  return summary;
}
