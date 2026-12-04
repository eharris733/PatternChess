// The email shell: brand header, label, body blocks, sign-off and the
// footer (why you got it, settings, one-click unsubscribe, postal address).
// Table-based HTML in the site's light palette plus a plain-text part. No
// remote images except a block that asks for one (feature 1's board), no
// emoji (CLAUDE.md).
//
// Two styles:
//   'branded' (default)  the card with the PatternChess wordmark.
//   'plain'              feature 13's founder-style email: no card, no
//                        wordmark or label, CTAs as plain links, same
//                        footer (welcome uses it; see plainHtml).
//
// Reply-To: the send path adds `Reply-To: REPLY_TO` unless a kind sets
// `replyTo: false` (only confirm does; README "Reply-To").

import { commonCopy } from '../copy/common';
import { blockHtml, blockText, type Block } from './blocks';
import { esc, GOLD, INK, LINE, MONO, MUTED, PAPER, SANS, SERIF } from './format';
import type { EmailData, EmailLinks, RenderedEmail } from './types';

export interface Body {
  subject: string;
  preheader: string;
  /** Small caps label above the body (branded style only). */
  label: string;
  blocks: Block[];
  /** Combined variant id from pickSlots; omit for kinds without variants. */
  variant?: string | null;
  style?: 'branded' | 'plain';
  /** false = never add Reply-To (RenderedEmail.replyTo). */
  replyTo?: boolean;
  /** The footer's "why you got this" line; default commonCopy.footerWhy (training reminders). */
  footerWhy?: string;
}

function footerHtml(b: Body, d: EmailData, links: EmailLinks): string {
  const c = commonCopy(d.locale);
  return `${esc(b.footerWhy ?? c.footerWhy)}
      <a href="${esc(links.settings)}" style="color:${MUTED};">${esc(c.footerSettingsLink)}</a> ${esc(c.footerJoin)}
      <a href="${esc(links.unsubscribe)}" style="color:${MUTED};">${esc(c.footerUnsubscribeLink)}</a>.<br>
      ${esc(c.postalAddress)}`;
}

function textPart(b: Body, d: EmailData, links: EmailLinks): string {
  const c = commonCopy(d.locale);
  return [
    ...b.blocks.map((blk) => blockText(blk, d)).filter((t) => t !== ''),
    b.style === 'plain' ? `${c.signOff}\nPatternChess` : c.signOff,
    '',
    '--',
    b.footerWhy ?? c.footerWhy,
    `${c.footerSettingsText}: ${links.settings}`,
    `${c.footerUnsubscribeText}: ${links.unsubscribe}`,
    c.postalAddress,
  ].join('\n\n');
}

function brandedHtml(b: Body, d: EmailData, links: EmailLinks): string {
  const c = commonCopy(d.locale);
  const content = b.blocks.map((blk) => blockHtml(blk, d)).join('\n');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(b.subject)}</title></head>
<body style="margin:0;padding:0;background-color:${PAPER};" bgcolor="${PAPER}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(b.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PAPER}" style="background-color:${PAPER};">
<tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="max-width:540px;background-color:#FFFFFF;border:2px solid ${INK};">
    <tr><td style="padding:22px 26px 0;">
      <span style="font:22px/1 ${SERIF};color:${INK};">Pattern<i style="color:${GOLD};">Chess</i></span>
    </td></tr>
    <tr><td style="padding:18px 26px 0;font:bold 11px/1 ${MONO};letter-spacing:1px;text-transform:uppercase;color:${GOLD};">${esc(b.label)}</td></tr>
    <tr><td style="padding:12px 26px 6px;font:15px/1.6 ${SANS};color:${INK};">
      ${content}
      <p style="margin:0 0 4px;">${esc(c.signOff)}</p>
    </td></tr>
    <tr><td style="padding:14px 26px 22px;border-top:1px solid ${LINE};font:12px/1.6 ${SANS};color:${MUTED};">
      ${footerHtml(b, d, links)}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

/**
 * A block in the plain style: paragraphs as plain text, a CTA as an ordinary
 * underlined link in its own paragraph (a button would break the "personal
 * note" feel); anything else (board, stats …) renders as in the branded card.
 */
function plainBlockHtml(blk: Block, d: EmailData): string {
  switch (blk.kind) {
    case 'p':
      return blk.html ? `<p style="margin:0 0 16px;">${blk.html}</p>` : '';
    case 'cta':
      return `<p style="margin:0 0 16px;"><a href="${esc(blk.href)}" style="color:${GOLD};font-weight:bold;text-decoration:underline;">${esc(blk.label)}</a></p>`;
    default:
      return blockHtml(blk, d);
  }
}

/**
 * Feature 13: reads like a personal email from Elliot. White page, no card,
 * no wordmark, no label, left-aligned system-font text at a readable width;
 * links are plain underlined text. The footer (why you got it, settings,
 * one-click unsubscribe, postal address) is the same as the branded one,
 * below a thin rule. Used by welcome (templates/kinds/welcome.ts); any kind
 * can opt in with `style: 'plain'`.
 */
function plainHtml(b: Body, d: EmailData, links: EmailLinks): string {
  const c = commonCopy(d.locale);
  const content = b.blocks.map((blk) => plainBlockHtml(blk, d)).filter(Boolean).join('\n');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(b.subject)}</title></head>
<body style="margin:0;padding:0;background-color:#FFFFFF;" bgcolor="#FFFFFF">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(b.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="background-color:#FFFFFF;">
<tr><td style="padding:24px 20px;">
  <div style="max-width:560px;font:15px/1.6 ${SANS};color:${INK};text-align:left;">
${content}
    <p style="margin:0 0 32px;">${esc(c.signOff)}<br><span style="color:${MUTED};">PatternChess</span></p>
    <div style="padding-top:12px;border-top:1px solid ${LINE};font:12px/1.6 ${SANS};color:${MUTED};">${footerHtml(b, d, links)}</div>
  </div>
</td></tr>
</table>
</body></html>`;
}

export function layout(b: Body, d: EmailData, links: EmailLinks): RenderedEmail {
  const html = b.style === 'plain' ? plainHtml(b, d, links) : brandedHtml(b, d, links);
  return {
    subject: b.subject,
    preheader: b.preheader,
    html,
    text: textPart(b, d, links),
    variant: b.variant ?? null,
    ...(b.replyTo === false ? { replyTo: false } : {}),
  };
}
