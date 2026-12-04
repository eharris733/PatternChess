// Sign-in emails (2026-12-03, email sign-up): confirm an address, reset a
// password, a one-time sign-in link. Better Auth makes the link; Pages
// Functions hand it here over the NOTIFIER binding (`sendAuthLink`), because
// this Worker owns the Email Service binding. Security mail: no unsubscribe,
// no Reply-To, no tracking, English only, never logged to email_sends (the
// address may not belong to an account yet).
import { commonCopy } from './copy/common';
import { capture, devMailboxOn } from './devMailbox';
import { mayReceive, parseRecipients } from './outbox';
import { esc, GOLD, INK, LINE, MUTED, PAPER, SANS, SERIF } from './templates/format';
import { FROM_ADDRESS, FROM_NAME, type RenderedEmail } from './templates/types';

export const AUTH_EMAIL_KINDS = ['verify', 'reset', 'magic'] as const;
export type AuthEmailKind = (typeof AUTH_EMAIL_KINDS)[number];

const COPY: Record<AuthEmailKind, { subject: string; lead: string; cta: string; note: string }> = {
  verify: {
    subject: 'Confirm your email for PatternChess',
    lead: 'Confirm this address to finish setting up your PatternChess account. The link signs you in.',
    cta: 'Confirm my email',
    note: "The link works for an hour. If you didn't sign up, ignore this email and nothing happens.",
  },
  reset: {
    subject: 'Reset your PatternChess password',
    lead: 'Someone asked to reset the password for the PatternChess account at this address.',
    cta: 'Choose a new password',
    note: "The link works for an hour. If you didn't ask for it, ignore this email: your password stays the same.",
  },
  magic: {
    subject: 'Your PatternChess sign-in link',
    lead: 'Here is your link to sign in to PatternChess.',
    cta: 'Sign in',
    note: "The link works once, for five minutes. If you didn't ask for it, ignore this email.",
  },
};

export function renderAuthEmail(kind: AuthEmailKind, url: string): RenderedEmail {
  const c = COPY[kind];
  const postal = commonCopy('en').postalAddress;
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(c.subject)}</title></head>
<body style="margin:0;padding:0;background:${PAPER};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:2px solid ${INK};">
    <tr><td style="padding:24px 28px 8px;font-family:${SERIF};font-size:22px;color:${INK};">Pattern<i style="color:${GOLD};">Chess</i></td></tr>
    <tr><td style="padding:8px 28px;font-family:${SANS};font-size:16px;line-height:1.5;color:${INK};">${esc(c.lead)}</td></tr>
    <tr><td style="padding:16px 28px;">
      <a href="${esc(url)}" style="display:inline-block;background:${GOLD};color:#FFFFFF;font-family:${SANS};font-size:15px;font-weight:bold;text-decoration:none;padding:12px 20px;border:2px solid ${INK};">${esc(c.cta)}</a>
    </td></tr>
    <tr><td style="padding:0 28px 8px;font-family:${SANS};font-size:13px;line-height:1.5;color:${INK};">Or paste this link into your browser:<br><span style="word-break:break-all;color:${MUTED};">${esc(url)}</span></td></tr>
    <tr><td style="padding:8px 28px 24px;font-family:${SANS};font-size:13px;line-height:1.5;color:${INK};border-top:1px solid ${LINE};">${esc(c.note)}</td></tr>
  </table>
  <p style="font-family:${SANS};font-size:11px;color:${MUTED};margin:16px 0 0;">${esc(postal)}</p>
</td></tr></table>
</body></html>`;
  const text = [c.lead, `${c.cta}: ${url}`, c.note, '--', postal].join('\n\n');
  return { subject: c.subject, preheader: c.lead, html, text, variant: null, replyTo: false };
}

/** A link Better Auth made for this deployment: http(s) only, no credentials in it. */
export function isAuthLink(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 2048) return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password;
  } catch {
    return false;
  }
}

export interface AuthMailEnv {
  EMAIL: SendEmail;
  SEND_MODE: string;
  TEST_RECIPIENTS: string;
  DEV_MAILBOX?: string;
}

export async function sendAuthEmail(
  env: AuthMailEnv,
  input: { kind: unknown; to: unknown; url: unknown },
): Promise<{ sent: boolean; reason?: string }> {
  const kind = input.kind as AuthEmailKind;
  if (!AUTH_EMAIL_KINDS.includes(kind)) return { sent: false, reason: 'bad_kind' };
  const to = typeof input.to === 'string' ? input.to.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || /@(lichess|guest)\.invalid$/i.test(to)) return { sent: false, reason: 'bad_address' };
  if (!isAuthLink(input.url)) return { sent: false, reason: 'bad_url' };
  const email = renderAuthEmail(kind, input.url);
  if (devMailboxOn(env)) {
    capture('auth', to, email);
    return { sent: true };
  }
  if (!mayReceive(env.SEND_MODE, parseRecipients(env.TEST_RECIPIENTS), to)) return { sent: false, reason: 'test_mode' };
  await env.EMAIL.send({
    from: { email: FROM_ADDRESS, name: FROM_NAME },
    to,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
  return { sent: true };
}
