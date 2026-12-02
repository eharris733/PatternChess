// welcome copy, English. Sent once, at any hour, to a new account (< 2 days):
// a short personal note from Elliot in the plain layout (feature 13).
//
// Slots (subject/preheader plain text; the rest HTML, already escaped):
//   subject, preheader
//   opener   first paragraph after the greeting (o1 = the original copy)
//   how      how the ladder works (new in v2)
//   emails   what we'll send and how to change it (e1 = the original copy)
//   closer   a last line; c2–c4 invite a reply (see below)
// Fixed: cta.
//
// Replies: welcome keeps Reply-To. With REPLY_TO unset a reply goes to the
// From address (elliot@patternchess.com), which is a real inbox, so asking a
// question is safe either way.
//
// Data: d.plan is loaded for welcome (facts/plan.ts); d.featured is not, so
// nothing here reads it. d.dueNow can be 0 (no games synced yet).

import { v, type VariantPool } from '../variants';
import { plural, planLine } from '../../templates/format';
import { fit, todaysCount } from '../snippets';

const SUBJECT_MAX = 70;

const subject: VariantPool = [
  v('s1', () => 'Your first PatternChess plan is ready'),
  v('s2', (d) => (d.dueNow > 0 ? `Welcome. Your games gave us ${plural(d.dueNow, 'position')} to work on` : null)),
  v('s3', () => 'Welcome to PatternChess, from Elliot'),
  v('s4', () => 'Ten minutes a day, built from your own games'),
  v('s5', (d) => (d.firstName ? fit(`${d.firstName}, your first plan is ready`, SUBJECT_MAX) : null)),
  v('s6', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `Your first ${plural(n, 'position')}, from your own games` : null;
  }),
];

const preheader: VariantPool = [
  v('p1', () => 'A few positions a day from your own games. That is the whole trick.'),
  v('p2', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `${plural(d.dueNow, 'position')} where a better move was there. Start with ${n}.` : null;
  }),
  v('p3', () => 'Every mistake comes back at a wider gap until the right move is automatic.'),
  v('p4', (d) =>
    d.gamesGoal > 0
      ? `${plural(d.positionsGoal, 'position')} and ${plural(d.gamesGoal, 'game')} a day. That's the plan.`
      : `${plural(d.positionsGoal, 'position')} a day. That's the plan.`,
  ),
  v('p5', () => 'A short note on how to get the most out of it.'),
];

const opener: VariantPool = [
  v(
    'o1',
    (d) =>
      `Thanks for signing up. Your games already show what you need to fix, so PatternChess turns them into a daily plan: <b>${planLine(d)}</b>.`,
  ),
  v('o2', (d) => `I'm Elliot, and I make PatternChess. Thanks for signing up. Your daily plan is <b>${planLine(d)}</b>.`),
  v('o3', (d) =>
    d.dueNow > 0
      ? `Thanks for signing up. We went through your games and found <b>${plural(d.dueNow, 'position')}</b> where a better move was there to find. ${d.dueNow === 1 ? "It's" : "They're"} your training queue now.`
      : null,
  ),
  v(
    'o4',
    () =>
      "Thanks for signing up. Every position in your plan comes from a game you played, so the patterns you drill are the ones you'll actually meet.",
  ),
];

const how: VariantPool = [
  v(
    'h1',
    () =>
      'Solve a position on the first try and it comes back in 3 days, then 7, then 21. Miss it and you see it again tomorrow. Four clean solves and it counts as mastered.',
  ),
  v('h2', () => 'Each position comes back on day 1, 3, 7 and 21, at a wider gap each time, until the right move is automatic.'),
  v('h3', () => 'The routine I suggest: do the positions, then play. Your new games feed tomorrow\'s queue.'),
  v('h4', (d) => {
    const p = d.plan;
    if (!p || (p.openings.goal <= 0 && p.endgames.goal <= 0)) return null;
    const parts: string[] = [];
    if (p.openings.goal > 0) parts.push(`${plural(p.openings.goal, 'opening review')} from lines where you left theory`);
    if (p.endgames.goal > 0) parts.push(`${plural(p.endgames.goal, 'endgame')} to play out`);
    return `Your plan also has ${parts.join(' and ')}. Same idea: your games, your gaps.`;
  }),
];

const emails: VariantPool = [
  v(
    'e1',
    () =>
      "I'll send you a short reminder on days you have training due, and a progress report on Sundays. If that's too much, change it with the links at the bottom of any email.",
  ),
  v(
    'e2',
    () =>
      'On days you have positions due I send a short reminder, and on Sundays a recap of your week. Too many emails? The links at the bottom change that in one click.',
  ),
  v(
    'e3',
    () =>
      'Expect a short note on days training is due and a report every Sunday. You can change either one from the bottom of any email.',
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Good luck in your next game.'),
  v(
    'c2',
    () =>
      'One question, if you have a minute: what keeps costing you games right now? Hit reply and tell me. It comes straight to me.',
  ),
  v('c3', () => 'If anything is confusing or broken, reply to this email. It comes straight to me.'),
  v(
    'c4',
    () =>
      'What do you want to fix first: openings, tactics, endgames, time trouble? Reply and tell me. It helps me decide what to build next.',
  ),
];

export const welcomeEn = {
  slots: { subject, preheader, opener, how, emails, closer },
  /** Branded-layout label (unused by the plain layout welcome renders in). */
  label: 'Welcome',
  cta: "Start today's plan",
};

export type WelcomeCopy = typeof welcomeEn;
