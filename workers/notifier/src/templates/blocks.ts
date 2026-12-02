// Email body blocks: each renders to table-based HTML (inline styles) and to
// plain text. Kinds build a Block[]; layout.ts wraps them in the shell.
//
// Blocks: p, streak, stats, cta, events, plus the email v2 ones:
//   board      feature 1  one position as an image + caption + link
//   plan       feature 5  the full plan, one row per step
//   note       feature 3  a personal note (quote style)
//   deltaStats feature 6  stats with week-over-week change

import { commonCopy } from '../copy/common';
import { countOf, esc, GOLD, INK, LINE, MONO, MUTED, SANS, stripHtml } from './format';
import type { EmailData, NearbyEvents } from './types';

export interface PlanRow {
  /** The step's title as the app's plan card says it: 'Fix 10 blunders', 'Review 3 openings', "Today's lesson", 'Play 1 game'. */
  label: string;
  /** 'N/M today' style value, or a short status ('Done'). */
  value: string;
  /** A second line under the label: the queue ('23 in queue') or the lesson's title. */
  detail?: string;
  /** Optional tracked link for the step. */
  href?: string;
  done?: boolean;
}

export type Block =
  | { kind: 'p'; html: string }
  | { kind: 'streak' }
  | { kind: 'stats'; rows: Array<[string, string]> }
  | { kind: 'cta'; label: string; href: string }
  | { kind: 'events'; events: NearbyEvents }
  /**
   * Feature 1: a board image (absolute URL from board/url.ts boardImageUrl),
   * linked to `href`. `caption` (bold) and `detail` (small) go under it,
   * then an optional text link `linkLabel`. `fen` goes in the plain-text
   * part, so a text-only reader can still set the position up.
   */
  | { kind: 'board'; imageUrl: string; alt: string; caption?: string; detail?: string; linkLabel?: string; fen?: string; href: string }
  /** Feature 5: plan steps in DailyHabitCard order. */
  | { kind: 'plan'; steps: PlanRow[] }
  /** Feature 3: a personal note (plain text) under an optional small `label`, with an optional `attribution` line. */
  | { kind: 'note'; text: string; label?: string; attribution?: string }
  /**
   * Feature 6: [label, value, change vs last week ('+3', '-1', '' for none)];
   * `caption` names the change column ('Change vs the week before').
   */
  | { kind: 'deltaStats'; rows: Array<[string, string, string]>; caption?: string };

function streakRow(d: EmailData): string {
  const days = d.last7.slice(-7);
  const cells = days
    .map((on, i) => {
      const today = i === days.length - 1;
      const bg = on ? GOLD : '#FFFFFF';
      const border = today && !on ? `2px dashed ${GOLD}` : `2px solid ${INK}`;
      // Gmail drops the "background" shorthand and sizes on divs: use a
      // table cell with bgcolor + background-color, plus a spacer cell.
      return `<td width="30" height="30" bgcolor="${bg}" style="width:30px;height:30px;background-color:${bg};border:${border};font-size:1px;line-height:1px;">&nbsp;</td>${i < days.length - 1 ? '<td width="6" style="width:6px;font-size:1px;">&nbsp;</td>' : ''}`;
    })
    .join('');
  const c = commonCopy(d.locale).blocks;
  const freezes =
    d.streakFreezes > 0
      ? `<div style="margin-top:8px;font:12px/1.4 ${SANS};color:${MUTED};">${esc(c.freezesBanked(d.streakFreezes, countOf(d.streakFreezes, c.streakFreeze, d.locale)))}</div>`
      : '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;">
    <tr><td style="padding-bottom:8px;font:bold 28px/1 ${SANS};color:${INK};">${d.streak}<span style="font:13px/1 ${MONO};color:${MUTED};text-transform:uppercase;letter-spacing:0.5px;">&nbsp; ${esc(c.dayStreak(d.streak))}</span></td></tr>
    <tr><td><table role="presentation" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>${freezes}</td></tr>
  </table>`;
}

function statsTable(rows: Array<[string, string]>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border:2px solid ${INK};">
    ${rows
      .map(
        ([label, value], i) => `<tr>
          <td style="padding:10px 14px;font:12px/1.4 ${MONO};text-transform:uppercase;letter-spacing:0.5px;color:${MUTED};${i < rows.length - 1 ? `border-bottom:1px solid ${LINE};` : ''}">${esc(label)}</td>
          <td align="right" style="padding:10px 14px;font:bold 16px/1.4 ${SANS};color:${INK};${i < rows.length - 1 ? `border-bottom:1px solid ${LINE};` : ''}">${esc(value)}</td>
        </tr>`,
      )
      .join('')}
  </table>`;
}

/** "Events near you": one row per tournament (linked title, date, club), then the state's full list. */
function eventsSection(ev: NearbyEvents, d: EmailData): string {
  const c = commonCopy(d.locale).blocks;
  const rows = ev.items
    .map(
      (e, i) => `<tr><td style="padding:10px 0;${i < ev.items.length - 1 ? `border-bottom:1px solid ${LINE};` : ''}">
        <a href="${esc(e.url)}" style="font:bold 15px/1.4 ${SANS};color:${INK};text-decoration:none;">${esc(e.title)}</a>
        <div style="font:13px/1.5 ${SANS};color:${MUTED};">${esc(e.when)}${e.where ? `<br>${esc(e.where)}` : ''}</div>
      </td></tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:10px 0 20px;border-top:2px solid ${INK};">
    <tr><td style="padding:14px 0 2px;font:bold 11px/1 ${MONO};letter-spacing:1px;text-transform:uppercase;color:${GOLD};">${esc(c.eventsTitle)}</td></tr>
    <tr><td style="padding:6px 0 2px;font:13px/1.5 ${SANS};color:${INK};">${esc(c.eventsIntro(ev.stateName))}</td></tr>
    ${rows}
    <tr><td style="padding:8px 0 0;"><a href="${esc(ev.seeAllUrl)}" style="font:bold 12px/1 ${MONO};letter-spacing:0.5px;text-transform:uppercase;color:${GOLD};">${esc(c.eventsAll(ev.stateName))}</a></td></tr>
  </table>`;
}

function cta(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;"><tr>
    <td bgcolor="${GOLD}" style="background-color:${GOLD};border:2px solid ${INK};">
      <a href="${esc(href)}" style="display:inline-block;padding:13px 24px;font:bold 13px/1 ${MONO};letter-spacing:0.5px;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">${esc(label)}</a>
    </td>
  </tr></table>`;
}

// --- feature blocks -------------------------------------------------------------

/**
 * Feature 1: the board image (640 px PNG shown at 320, with width/height set
 * so clients reserve the space while images are blocked, and alt text that
 * describes the position), linked to the drill, then the caption, detail and
 * a text link.
 */
function boardBlock(b: Extract<Block, { kind: 'board' }>): string {
  const rows = [
    `<tr><td><a href="${esc(b.href)}" style="text-decoration:none;"><img src="${esc(b.imageUrl)}" width="320" height="320" alt="${esc(b.alt)}" style="display:block;width:320px;max-width:100%;height:auto;border:2px solid ${INK};font:13px/1.4 ${SANS};color:${MUTED};"></a></td></tr>`,
  ];
  if (b.caption) rows.push(`<tr><td style="padding:10px 0 0;font:bold 15px/1.4 ${SANS};color:${INK};">${esc(b.caption)}</td></tr>`);
  if (b.detail) rows.push(`<tr><td style="padding:2px 0 0;font:13px/1.5 ${SANS};color:${MUTED};">${esc(b.detail)}</td></tr>`);
  if (b.linkLabel) {
    rows.push(
      `<tr><td style="padding:8px 0 0;"><a href="${esc(b.href)}" style="font:bold 12px/1 ${MONO};letter-spacing:0.5px;text-transform:uppercase;color:${GOLD};">${esc(b.linkLabel)}</a></td></tr>`,
    );
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;">${rows.join('')}</table>`;
}

/**
 * Feature 5: the plan card, one row per step in the app's order: the title
 * (linked when the step has a link) over its queue line, and today's
 * progress on the right ('Done' in gold).
 */
function planBlock(steps: PlanRow[]): string {
  const last = steps.length - 1;
  const body = steps
    .map((s, i) => {
      const rule = i < last ? `border-bottom:1px solid ${LINE};` : '';
      const title = s.href
        ? `<a href="${esc(s.href)}" style="color:${INK};text-decoration:none;">${esc(s.label)}</a>`
        : esc(s.label);
      const detail = s.detail ? `<div style="margin-top:2px;font:13px/1.4 ${SANS};color:${MUTED};">${esc(s.detail)}</div>` : '';
      return `<tr>
          <td style="padding:11px 0 11px 14px;font:bold 15px/1.4 ${SANS};color:${INK};${rule}">${title}${detail}</td>
          <td align="right" valign="top" style="padding:12px 14px 11px 8px;font:bold 13px/1.4 ${MONO};color:${s.done ? GOLD : INK};white-space:nowrap;${rule}">${s.value ? esc(s.value) : '&nbsp;'}</td>
        </tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border:2px solid ${INK};">${body}</table>`;
}

/** Feature 3: the note as a gold-ruled quote under a small mono label (text is plain, escaped here). */
function noteBlock(b: Extract<Block, { kind: 'note' }>): string {
  const label = b.label
    ? `<tr><td style="padding:0 0 8px;font:bold 11px/1 ${MONO};letter-spacing:1px;text-transform:uppercase;color:${GOLD};">${esc(b.label)}</td></tr>`
    : '';
  const attribution = b.attribution
    ? `<div style="margin-top:8px;font:13px/1.4 ${SANS};color:${MUTED};">${esc(b.attribution)}</div>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;">
    ${label}
    <tr><td style="padding:2px 0 2px 14px;border-left:3px solid ${GOLD};font:16px/1.6 ${SANS};color:${INK};">${esc(b.text)}${attribution}</td></tr>
  </table>`;
}

/**
 * Feature 6: stats with a third column for the change vs last week (gold for
 * up, muted for down, blank for no change) under an optional column caption.
 */
function deltaStatsBlock(b: Extract<Block, { kind: 'deltaStats' }>): string {
  const last = b.rows.length - 1;
  const rule = (i: number) => (i < last ? `border-bottom:1px solid ${LINE};` : '');
  const head = b.caption
    ? `<tr><td colspan="3" align="right" style="padding:8px 14px 0;font:11px/1.4 ${MONO};letter-spacing:0.5px;text-transform:uppercase;color:${MUTED};">${esc(b.caption)}</td></tr>`
    : '';
  const body = b.rows
    .map(([label, value, change], i) => {
      const color = change.startsWith('+') ? GOLD : MUTED;
      return `<tr>
          <td style="padding:10px 0 10px 14px;font:12px/1.4 ${MONO};text-transform:uppercase;letter-spacing:0.5px;color:${MUTED};${rule(i)}">${esc(label)}</td>
          <td align="right" style="padding:10px 0 10px 8px;font:bold 16px/1.4 ${SANS};color:${INK};white-space:nowrap;${rule(i)}">${esc(value)}</td>
          <td align="right" width="56" style="width:56px;padding:10px 14px 10px 8px;font:bold 13px/1.4 ${MONO};color:${color};white-space:nowrap;${rule(i)}">${change ? esc(change) : '&nbsp;'}</td>
        </tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border:2px solid ${INK};">
    ${head}${body}
  </table>`;
}

export function blockHtml(blk: Block, d: EmailData): string {
  switch (blk.kind) {
    case 'p':
      return `<p style="margin:0 0 14px;">${blk.html}</p>`;
    case 'streak':
      return streakRow(d);
    case 'stats':
      return statsTable(blk.rows);
    case 'cta':
      return cta(blk.label, blk.href);
    case 'events':
      return eventsSection(blk.events, d);
    case 'board':
      return boardBlock(blk);
    case 'plan':
      return planBlock(blk.steps);
    case 'note':
      return noteBlock(blk);
    case 'deltaStats':
      return deltaStatsBlock(blk);
  }
}

export function blockText(blk: Block, d: EmailData): string {
  switch (blk.kind) {
    case 'p':
      return stripHtml(blk.html);
    case 'streak':
      return commonCopy(d.locale).blocks.streakText(
        d.streak,
        d.streakFreezes > 0 ? countOf(d.streakFreezes, commonCopy(d.locale).blocks.freeze, d.locale) : null,
      );
    case 'stats':
      return blk.rows.map(([l, v]) => `${l}: ${v}`).join('\n');
    case 'cta':
      return `${blk.label}: ${blk.href}`;
    case 'events': {
      const c = commonCopy(d.locale).blocks;
      return [
        `${c.eventsTitle.toUpperCase()}\n${c.eventsIntro(blk.events.stateName)}`,
        ...blk.events.items.map((e) => [e.title, e.when, e.where, e.url].filter(Boolean).join('\n')),
        `${c.eventsAll(blk.events.stateName)}: ${blk.events.seeAllUrl}`,
      ].join('\n\n');
    }
    case 'board':
      return [
        `[${blk.alt}]`,
        blk.fen ? `FEN: ${blk.fen}` : null,
        blk.caption,
        blk.detail,
        // The caption is already on its own line: label the link only when
        // there is a link label, else print the bare URL.
        blk.linkLabel ? `${blk.linkLabel}: ${blk.href}` : blk.href,
      ]
        .filter(Boolean)
        .join('\n');
    case 'plan':
      return blk.steps
        .map((s) => `- ${s.label}${s.value ? `: ${s.value}` : ''}${s.detail ? ` (${s.detail})` : ''}${s.href ? `\n  ${s.href}` : ''}`)
        .join('\n');
    case 'note':
      return [blk.label ? blk.label.toUpperCase() : null, blk.attribution ? `"${blk.text}"\n${blk.attribution}` : blk.text]
        .filter(Boolean)
        .join('\n');
    case 'deltaStats':
      return [
        ...blk.rows.map(([l, v, c]) => `${l}: ${v}${c ? ` (${c})` : ''}`),
        ...(blk.caption && blk.rows.some(([, , c]) => c) ? [`(${blk.caption})`] : []),
      ].join('\n');
  }
}

