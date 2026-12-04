// The send path for one outbox row:
//
//   holdout?  → log the would-be email (holdout = 1, variant recorded), send nothing
//   insert the email_sends row as 'pending' (dedupe conflict → skip: already sent)
//   confirm?  → mint the confirmation token
//   render with tracked links (the row id is in every app link, links.ts)
//   send (or capture in the dev mailbox) with List-Unsubscribe (+ Reply-To)
//   mark 'sent' with provider id + variant
// Anything failing before delivery deletes the row (the next hour retries);
// a failed 'sent' update after delivery only logs and leaves the row
// pending, which counts as sent (never a second copy).
//
// Dry runs render with direct links and touch nothing.

import { capture, devMailboxOn } from './devMailbox';
import { isHeldOut, holdoutPct } from './holdout';
import { boardSecret, linkSecret } from './links';
import { buildLinks, toEmailData, unsubscribeHeaders, type LinkBases, type LinkTracking, type OutboxRow } from './outbox';
import { dropSend, insertSend, markSent } from './sendLog';
import { newConfirmToken } from './store';
import { renderEmail } from './templates/index';
import { FROM_ADDRESS, FROM_NAME, type DirectEmailKind, type EmailKind, type EmailLinks, type Locale, type RenderedEmail } from './templates/types';

export interface SendEnv {
  EMAIL: SendEmail;
  DB: D1Database;
  APP_URL: string;
  EMAIL_URL: string;
  ADMIN_SECRET?: string;
  /** Signs tracked links (links.ts); falls back to ADMIN_SECRET. */
  LINK_SECRET?: string;
  /** Percent of players held out of reminder kinds (holdout.ts); default 5, "0" disables. */
  HOLDOUT_PCT?: string;
  /** Reply-To address for emails that allow it (RenderedEmail.replyTo); unset = none. */
  REPLY_TO?: string;
  DEV_MAILBOX?: string;
}

export type SendableRow = OutboxRow & { kind: EmailKind; to_email: string };

export function bases(env: Pick<SendEnv, 'APP_URL' | 'EMAIL_URL' | 'LINK_SECRET' | 'ADMIN_SECRET'>): LinkBases {
  return { app: env.APP_URL.replace(/\/$/, ''), email: env.EMAIL_URL.replace(/\/$/, ''), boardSecret: boardSecret(env) };
}

export interface RenderOverrides {
  /** Render in this language instead of the player's. */
  locale?: Locale;
  /** Force slot variants, e.g. 's2.o1' (copy/variants.ts). */
  variant?: string;
}

/** Renders a row as `kind` (its own kind unless overridden) with the given links. */
export function renderRow(row: OutboxRow, kind: EmailKind, links: EmailLinks, overrides: RenderOverrides = {}): RenderedEmail {
  const data = toEmailData(row.data);
  if (overrides.locale) data.locale = overrides.locale;
  if (overrides.variant) data.variantOverride = overrides.variant;
  return renderEmail(kind, data, links);
}

/** Untracked links (previews, dry runs, samples). */
export function plainLinks(env: SendEnv, row: OutboxRow, kind: EmailKind, confirmToken?: string): EmailLinks {
  return buildLinks(bases(env), kind, row.unsub_token, confirmToken);
}

/** Hands one rendered email to Cloudflare Email Service (or the dev mailbox). Returns the message id. */
export async function deliverEmail(
  env: SendEnv,
  kind: EmailKind | DirectEmailKind,
  to: string,
  email: RenderedEmail,
  links: EmailLinks,
): Promise<string | null> {
  if (devMailboxOn(env)) return capture(kind, to, email);
  const result = await env.EMAIL.send({
    from: { email: FROM_ADDRESS, name: FROM_NAME },
    to,
    subject: email.subject,
    html: email.html,
    text: email.text,
    headers: unsubscribeHeaders(links),
    ...(env.REPLY_TO && email.replyTo !== false ? { replyTo: env.REPLY_TO } : {}),
  });
  return result.messageId ?? null;
}

export type SendOutcome =
  | { status: 'sent'; sendId: number; messageId: string | null; subject: string; variant: string | null }
  | { status: 'held'; sendId: number | null; variant: string | null }
  | { status: 'duplicate' }
  | { status: 'would-send'; subject: string; variant: string | null; holdout: boolean };

export interface SendOptions {
  now?: Date;
  dryRun?: boolean;
  /** Skip the holdout check (confirm links asked for by the player, admin tools). */
  noHoldout?: boolean;
}

/**
 * Sends (or holds, or dry-runs) one outbox row to row.to_email. Throws when
 * delivery fails, after removing the pending log row; once delivered it never
 * throws (a failed 'sent' update is logged and the row stays pending).
 */
export async function sendRow(env: SendEnv, row: SendableRow, opts: SendOptions = {}): Promise<SendOutcome> {
  const now = opts.now ?? new Date();
  const held = !opts.noHoldout && isHeldOut(row.kind, row.user_id, holdoutPct(env.HOLDOUT_PCT));
  const base = {
    user_id: row.user_id,
    kind: row.kind,
    to_email: row.to_email,
    meta: row.meta,
    dedupe_key: row.dedupe_key,
  };

  if (opts.dryRun) {
    const email = renderRow(row, row.kind, plainLinks(env, row, row.kind, row.kind === 'confirm' ? 'dry-run' : undefined));
    return { status: 'would-send', subject: email.subject, variant: email.variant, holdout: held };
  }

  if (held) {
    const email = renderRow(row, row.kind, plainLinks(env, row, row.kind));
    const sendId = await insertSend(env.DB, { ...base, holdout: true, status: 'sent', variant: email.variant }, now);
    return sendId === null ? { status: 'duplicate' } : { status: 'held', sendId, variant: email.variant };
  }

  const sendId = await insertSend(env.DB, { ...base, status: 'pending' }, now);
  if (sendId === null) return { status: 'duplicate' };
  let email: RenderedEmail;
  let messageId: string | null;
  try {
    // Minted after the insert, so a duplicate never leaves an unused token.
    const confirmToken = row.kind === 'confirm' ? await newConfirmToken(env.DB, row.user_id, row.to_email, now) : undefined;
    const track: LinkTracking = { sendId, secret: linkSecret(env) };
    const links = buildLinks(bases(env), row.kind, row.unsub_token, confirmToken, track);
    email = renderRow(row, row.kind, links);
    messageId = await deliverEmail(env, row.kind, row.to_email, email, links);
  } catch (err) {
    // Nothing went out: forget the row so the next run retries.
    await dropSend(env.DB, sendId).catch((e) => console.error('[notifier] could not drop a failed send', e));
    throw err;
  }
  // The email is out. If the log update fails the row stays 'pending', which
  // still counts as sent for spacing and dedupe (facts/core.ts): never drop it
  // here, or the next run would send the same email again.
  try {
    await markSent(env.DB, sendId, { provider_id: messageId, variant: email.variant });
  } catch (err) {
    console.error(`[notifier] send ${sendId} went out but could not be marked sent; left pending`, err);
  }
  return { status: 'sent', sendId, messageId, subject: email.subject, variant: email.variant };
}
