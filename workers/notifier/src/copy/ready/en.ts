// ready copy, English. Sent once when a player's games have been analyzed and
// they have blunders but have never trained (rules/ready.ts). The body
// carries the featured board when d.featured is set (sections/featured.ts),
// so openers point at it without repeating its caption.
//
// Slots (subject/preheader plain text; opener/closer HTML, already escaped):
//   subject, preheader, opener, closer
// Fixed: label, cta.

import { v, type VariantPool } from '../variants';
import { esc, plural } from '../../templates/format';
import { fit, isAre, shortDate, todaysCount } from '../snippets';
import type { EmailData } from '../../templates/types';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

/** Blunders the first session asks for. */
const first = (d: EmailData) => todaysCount(d.positionsGoal, d.dueNow);

const subject: VariantPool = [
  v('s1', (d) => `${plural(d.dueNow, 'blunder')} from your games, ready to train`),
  v('s2', (d) =>
    d.featured ? fit(`Move ${d.featured.moveNumber}, you played ${d.featured.playedSan}. There was better.`, SUBJECT_MAX) : null,
  ),
  v('s3', (d) => (first(d) > 0 ? `Your first ${plural(first(d), 'blunder')} ${isAre(first(d))} ready` : null)),
  v('s4', (d) =>
    d.featured?.openingName ? fit(`A blunder from your ${d.featured.openingName} is waiting`, SUBJECT_MAX) : null,
  ),
  v('s5', (d) => (d.dueNow > 0 ? `We found ${plural(d.dueNow, 'blunder')} worth a second look` : null)),
  v('s6', () => 'Five minutes, and your first session is done'),
];

const preheader: VariantPool = [
  v('p1', () => 'Your first session takes about five minutes.'),
  v('p2', (d) => (first(d) > 0 ? `Start with ${first(d)}. Each one comes back at a wider gap until it sticks.` : null)),
  v('p3', (d) => {
    const f = d.featured;
    const date = f ? shortDate(f.gameDate) : null;
    if (!f || !f.timeControl || !date) return null;
    return fit(`From your ${f.timeControl} game on ${date}. Find the move you missed.`, PREHEADER_MAX);
  }),
  v('p4', () => 'Every one of them comes from a game you played.'),
  v('p5', () => 'Your games are analyzed. Here is what they turned up.'),
];

const opener: VariantPool = [
  v(
    'o1',
    (d) =>
      `We went through your games and found <b>${plural(d.dueNow, 'blunder')}</b>: ${d.dueNow === 1 ? 'a moment' : 'moments'} where one move changed the game. Each one comes back on day 1, 3, 7 and 21 until the right move is automatic.`,
  ),
  v(
    'o2',
    (d) =>
      `Your games are analyzed: <b>${plural(d.dueNow, 'blunder')}</b>, each with a stronger move to find. ${d.dueNow === 1 ? "It's" : "They're"} your training queue now.`,
  ),
  v('o3', (d) => {
    const f = d.featured;
    if (!f) return null;
    const date = shortDate(f.gameDate);
    const game = f.timeControl ? `your ${esc(f.timeControl)} game` : 'one of your games';
    return `Here's one to start with, from ${game}${date ? ` on ${date}` : ''}, move ${f.moveNumber}. You played <b>${esc(f.playedSan)}</b>. Have another look.`;
  }),
  v(
    'o4',
    (d) =>
      `Every blunder in your queue is a moment from your own games where a better move was there. There ${isAre(d.dueNow)} <b>${plural(d.dueNow, 'blunder')}</b> so far, and more arrive each time you play.`,
  ),
  v(
    'o5',
    (d) =>
      `<b>${plural(d.dueNow, 'blunder')}</b> from your games ${isAre(d.dueNow)} ready. Solve one on the first try and it comes back in 3 days, then 7, then 21. Miss it and you see it again tomorrow.`,
  ),
];

const closer: VariantPool = [
  v('c1', (d) => `Fix ${plural(first(d), 'blunder')}. That's today done.`),
  v('c2', (d) => (first(d) > 0 ? `Fixing ${plural(first(d), 'blunder')} is all today asks.` : null)),
  v('c3', (d) => (first(d) > 0 ? `Fix ${plural(first(d), 'blunder')} today. The queue builds from there.` : null)),
  v('c4', () => 'Take your time on each one. Checks, captures, threats, then move.'),
];

export const readyEn = {
  slots: { subject, preheader, opener, closer },
  label: 'Your blunders are ready',
  cta: 'Solve the first one',
};

export type ReadyCopy = typeof readyEn;
