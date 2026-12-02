// daily_plan copy, English. The worked example of the variant engine
// (copy/variants.ts): pool[0] of every slot is the original copy and always
// renders; later variants return null when they need data the player
// doesn't have (d.featured, d.recent, d.plan, the day of the week).
//
// Slots (all strings; `opener` and `closer` are HTML, already escaped):
//   subject, preheader, opener, closer
// Fixed strings (no variants): label, cta, stats.
//
// The body already carries the recent-games line (sections/recent.ts), the
// featured board (sections/featured.ts) and the day line (sections/day.ts),
// so openers and closers here don't repeat those; subjects and preheaders may.
//
// o1 (2026-12-02): the "That's N steps closer to GM" clause was dropped
// before any send recorded a variant (email_sends.variant is new in 0013).

import { v, type VariantPool } from '../variants';
import { esc, plural, planLine } from '../../templates/format';
import { daySubject } from '../../templates/sections/day';
import { fit, isAre, shortDate, todaysCount } from '../snippets';
import type { EmailData } from '../../templates/types';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

/** Rating gained this week in the most-played time control, or null. */
function ratingGain(d: EmailData): { gain: number; tc: string } | null {
  const r = d.recent;
  if (!r || r.ratingNow == null || r.ratingWeekAgo == null || !r.timeControl) return null;
  const gain = r.ratingNow - r.ratingWeekAgo;
  return gain > 0 ? { gain, tc: r.timeControl } : null;
}

/** "3 opening reviews and 2 endgame play-outs" from the full plan, or null. */
function extraSteps(d: EmailData): string | null {
  const p = d.plan;
  if (!p) return null;
  const parts: string[] = [];
  if (p.openings.goal > 0) parts.push(plural(p.openings.goal, 'opening review'));
  if (p.endgames.goal > 0) parts.push(plural(p.endgames.goal, 'endgame play-out'));
  return parts.length ? parts.join(' and ') : null;
}

const subject: VariantPool = [
  // The short plan line (positions + games) keeps the original subject's length
  // even once planLine learns the extra steps from d.plan (feature 5).
  v('s1', (d) => fit(`Today's plan: ${planLine(d)}`, SUBJECT_MAX) ?? `Today's plan: ${planLine({ ...d, plan: undefined })}`),
  v('s2', (d) => (d.dueNow > 0 ? `${plural(d.dueNow, 'position')} from your games ${isAre(d.dueNow)} due` : null)),
  v('s3', (d) => (d.featured ? fit(`You played ${d.featured.playedSan} here. What's stronger?`, SUBJECT_MAX) : null)),
  v('s4', (d) => {
    const g = ratingGain(d);
    return g ? fit(`Up ${g.gain} in ${g.tc} this week. Today's positions are ready`, SUBJECT_MAX) : null;
  }),
  v('s5', (d) =>
    d.recent && d.recent.blundersYesterday >= 2
      ? `Yesterday's games left ${plural(d.recent.blundersYesterday, 'position')} to fix`
      : null,
  ),
  v('s6', (d) => (d.streak >= 3 && d.dueNow > 0 ? `Day ${d.streak + 1} of your streak: ${plural(d.dueNow, 'position')} due` : null)),
  v('s7', (d) => daySubject(d, todaysCount(d.positionsGoal, d.dueNow))),
  v('s8', (d) => {
    const l = d.plan?.lesson;
    return l ? fit(`${l.courseTitle}, day ${l.day}, is open today`, SUBJECT_MAX) : null;
  }),
];

const preheader: VariantPool = [
  v('p1', (d) => `${plural(d.dueNow, 'position')} due. About ten minutes.`),
  v('p2', (d) => `${plural(d.positionsGoal, 'position')} and today is done.`),
  v('p3', (d) => {
    const f = d.featured;
    if (!f) return null;
    const date = shortDate(f.gameDate);
    return fit(
      `Move ${f.moveNumber}${f.timeControl ? ` of your ${f.timeControl} game` : ''}${date ? ` on ${date}` : ''}. Find what you missed.`,
      PREHEADER_MAX,
    );
  }),
  v('p4', (d) => (d.dueNow > 0 ? `${plural(d.dueNow, 'position')} due, every one from a game you played.` : null)),
  v('p5', (d) => (d.streak >= 2 ? `${d.streak}-day streak. Today's session keeps it going.` : null)),
  v('p6', (d) => {
    const extra = extraSteps(d);
    return extra ? fit(`Positions first, then ${extra}.`, PREHEADER_MAX) : null;
  }),
];

const opener: VariantPool = [
  v('o1', (d) =>
    d.freshBlunders > 1
      ? `Your latest games added <b>${plural(d.freshBlunders, 'fresh blunder')}</b>. Each one is a pattern you get to fix before it costs you again.`
      : d.freshBlunders === 1
        ? 'Your latest games added one fresh blunder. Small, but it counts.'
        : 'No new games since yesterday. A game or two today gives tomorrow some fresh material.',
  ),
  v('o2', (d) =>
    d.dueNow > 0
      ? `<b>${plural(d.dueNow, 'position')}</b> from your own games ${isAre(d.dueNow)} back today. Solve one and it comes back later, at a wider gap, until the move is automatic.`
      : null,
  ),
  v('o3', (d) =>
    d.featured
      ? `In one of your games you played <b>${esc(d.featured.playedSan)}</b> on move ${d.featured.moveNumber}. There was something stronger, and it's in today's queue.`
      : null,
  ),
  v('o4', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `Quick one today: <b>${plural(n, 'position')}</b> and your training for the day is done.` : null;
  }),
  v('o5', (d) => {
    const r = d.recent;
    if (!r || r.gamesYesterday <= 0 || r.blundersYesterday !== 0) return null;
    return r.gamesYesterday === 1
      ? 'You played a game yesterday and it added no new blunders to your queue. Clean chess.'
      : `You played <b>${plural(r.gamesYesterday, 'game')}</b> yesterday and none of them added a new blunder to your queue. Clean chess.`;
  }),
  v('o6', (d) =>
    d.featured?.openingName
      ? `Today's queue includes a position from one of your <b>${esc(d.featured.openingName)}</b> games.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Stop procrastinating your improvement. Ten minutes today beats two hours next Sunday.'),
  v('c2', () => 'Short and daily is how patterns stick. Ten minutes is plenty.'),
  v('c3', (d) => (d.streak >= 2 ? `You're on a ${d.streak}-day streak. Today keeps it going.` : null)),
  v('c4', () => 'Before every move today: checks, captures, threats. Then decide.'),
  v('c5', (d) =>
    d.gamesGoal > 0
      ? `Then play ${d.gamesGoal === 1 ? 'your game' : `your ${d.gamesGoal} games`}. Anything you miss there turns into a position here.`
      : null,
  ),
  v('c6', () => 'Spaced repetition only works if you show up for it. Today counts.'),
];

export const dailyPlanEn = {
  slots: { subject, preheader, opener, closer },
  label: "Today's plan",
  cta: "Start today's plan",
  stats: { toTrain: 'Positions to train', due: 'Due in your queue', games: 'Games to play' },
};

export type DailyPlanCopy = typeof dailyPlanEn;
