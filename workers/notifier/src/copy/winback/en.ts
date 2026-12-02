// winback copy, English (feature 4). One set of slots per step, each a
// different angle (rules/winback.ts):
//   1  day 2–4    the queue grew while they were away
//   2  day 5–9    one position from their own games (d.featured)
//   3  day 10–20  progress that's waiting: positions one review from mastered
//   4  day 21–27  "should I stop emailing?" with a one-click pause (plain style)
// No guilt: nothing is lost while they're away, and saying so is true (a
// position's rung only drops on a miss). Transactional only: no pitches.
//
// Ids are unique across every step: <slot letter><step><n> ('s21' = step 2,
// subject 1). pool[0] of every slot renders with no d.winback / d.featured.
// `opener` and `closer` are HTML (escaped).

import { v, type VariantPool } from '../variants';
import { esc, plural } from '../../templates/format';
import type { EmailData } from '../../templates/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'Nov 28' from YYYY-MM-DD (null when unparseable). */
export function shortDate(ymd: string | null | undefined): string | null {
  const m = ymd ? /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd) : null;
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}` : null;
}

/** Positions waiting now: the win-back count when loaded, else the core due count. */
const queue = (d: EmailData) => d.winback?.queueNow ?? d.dueNow;
const isAre = (n: number) => (n === 1 ? 'is' : 'are');

// --- step 1: the queue grew ---------------------------------------------------

const step1 = {
  subject: [
    v('s11', (d) => (queue(d) > 0 ? `${plural(queue(d), 'position')} ready when you are` : 'Your positions are ready when you are')),
    v('s12', (d) => (d.winback?.newSinceLeft ? `${plural(d.winback.newSinceLeft, 'new position')} from your latest games` : null)),
    v('s13', (d) => (d.winback && d.winback.queueNow > d.winback.queueWhenLeft ? `Your queue grew to ${d.winback.queueNow}` : null)),
    v('s14', () => 'Picking up where you left off'),
  ] as VariantPool,
  preheader: [
    v('p11', () => 'Ten minutes is enough to get back in rhythm.'),
    v('p12', (d) => (d.winback ? `${plural(d.winback.daysAway, 'day')} since your last session. Everything you trained is still there.` : null)),
    v('p13', () => 'Nothing you learned has gone anywhere.'),
  ] as VariantPool,
  opener: [
    v('o11', (d) =>
      queue(d) > 0
        ? `<b>${plural(queue(d), 'position')}</b> from your own games ${isAre(queue(d))} waiting. Nothing resets while you're away: every position keeps its place on the ladder.`
        : "Your positions are right where you left them. Nothing resets while you're away: every position keeps its place on the ladder.",
    ),
    v('o12', (d) => {
      const w = d.winback;
      if (!w || w.queueNow <= w.queueWhenLeft) return null;
      const fresh = w.newSinceLeft ? `, including ${plural(w.newSinceLeft, 'new one')} from games you've played since` : '';
      return `When you last trained, <b>${w.queueWhenLeft}</b> ${w.queueWhenLeft === 1 ? 'position was' : 'positions were'} due. Now it's <b>${w.queueNow}</b>${fresh}. A short session brings it back down.`;
    }),
    v('o13', (d) =>
      d.winback?.newSinceLeft
        ? `You've played since your last session, and those games added <b>${plural(d.winback.newSinceLeft, 'new position')}</b> to your queue. Fresh mistakes are the best ones to train: you still remember the game.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c11', () => 'Ten minutes today is plenty.'),
    v('c12', () => 'Start with three positions and see how you feel.'),
    v('c13', () => 'Short sessions are how the patterns stick. One today gets you going again.'),
  ] as VariantPool,
};

// --- step 2: one position from their games --------------------------------------

const step2 = {
  subject: [
    v('s21', () => 'One position from your games'),
    v('s22', (d) => (d.featured ? `You played ${d.featured.playedSan} here. Can you find better?` : null)),
    v('s23', (d) => (d.featured?.openingName ? `A position from your ${d.featured.openingName}` : null)),
    v('s24', () => "Here's a quick one from your games"),
  ] as VariantPool,
  preheader: [
    v('p21', () => 'One position, one move. It takes a minute.'),
    v('p22', (d) => {
      const date = shortDate(d.featured?.gameDate);
      return date ? `From a game you played on ${date}.` : null;
    }),
    v('p23', () => 'Ease back in with one move.'),
  ] as VariantPool,
  opener: [
    v('o21', (d) =>
      d.featured
        ? "Here's one from your own games to ease back in. One position, one move."
        : `Your queue has <b>${plural(queue(d), 'position')}</b> from your own games. Pick one, find the move, and you're back in.`,
    ),
    v('o22', (d) => {
      const f = d.featured;
      if (!f?.timeControl) return null;
      const date = shortDate(f.gameDate);
      return `This came up in a ${esc(f.timeControl)} game${date ? ` on ${date}` : ''}. There was a stronger move than <b>${esc(f.playedSan)}</b>, and it's waiting in your queue.`;
    }),
    v('o23', (d) =>
      d.featured
        ? `On move ${d.featured.moveNumber} of one of your games, you played <b>${esc(d.featured.playedSan)}</b>. Have another look.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c21', () => 'Solve it and the rest of your queue is one click away.'),
    v('c22', () => 'If one position turns into five, great. If it stays at one, that still counts.'),
    v('c23', (d) => (queue(d) > 1 ? `${plural(queue(d) - 1, 'more position')} ${isAre(queue(d) - 1)} behind it when you're ready.` : null)),
  ] as VariantPool,
};

// --- step 3: progress that's waiting ---------------------------------------------

const step3 = {
  subject: [
    v('s31', () => 'Your progress is still here'),
    v('s32', (d) => (d.winback?.nearMastery ? `${plural(d.winback.nearMastery, 'position')} one review from mastered` : null)),
    v('s33', (d) => (d.winback?.mastered ? `You've mastered ${plural(d.winback.mastered, 'position')} so far` : null)),
  ] as VariantPool,
  preheader: [
    v('p31', () => 'Everything you trained is right where you left it.'),
    v('p32', (d) =>
      d.winback?.nearMasteryDue ? `${d.winback.nearMasteryDue} of them ${isAre(d.winback.nearMasteryDue)} due now.` : null,
    ),
    v('p33', () => 'A few right answers move them up.'),
  ] as VariantPool,
  opener: [
    v('o31', (d) => {
      const n = d.winback?.nearMastery ?? 0;
      if (n > 0) {
        return `<b>${plural(n, 'position')}</b> ${isAre(n)} one successful review away from mastered. Get ${n === 1 ? 'it' : 'them'} right on the first try and ${n === 1 ? 'it moves' : 'they move'} to the eight-week maintenance gap.`;
      }
      return 'Every position you trained is still on its rung. Nothing slid back while you were away: a position only drops when you miss it.';
    }),
    v('o32', (d) => {
      const w = d.winback;
      if (!w?.mastered) return null;
      const near = w.nearMastery > 0 ? `, and ${w.nearMastery} more ${isAre(w.nearMastery)} one review away` : '';
      return `So far you've mastered <b>${plural(w.mastered, 'position')}</b> from your own games${near}. Those are patterns you now see without thinking.`;
    }),
    v('o33', (d) =>
      d.winback?.nearMasteryDue
        ? `<b>${plural(d.winback.nearMasteryDue, 'position')}</b> on the last rung before mastered ${isAre(d.winback.nearMasteryDue)} due right now. Each first-try solve sends one to the eight-week maintenance gap.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c31', () => 'Ten minutes is enough to move a few of them up.'),
    v('c32', () => 'Start with whatever is at the top of your queue.'),
    v('c33', (d) => (queue(d) > 0 ? `${plural(queue(d), 'position')} ${isAre(queue(d))} due in all.` : null)),
  ] as VariantPool,
};

// --- step 4: should I stop emailing? (plain, founder style) -----------------------

const step4 = {
  subject: [
    v('s41', () => 'Should I stop emailing you?'),
    v('s42', () => 'Want me to pause these?'),
    v('s43', () => 'A quick question about these emails'),
  ] as VariantPool,
  preheader: [
    v('p41', () => 'One click and the reminders stop. No hard feelings.'),
    v('p42', () => 'Happy to keep going, happy to stop. Your call.'),
  ] as VariantPool,
  opener: [
    v('o41', (d) =>
      d.winback
        ? `You haven't trained in ${plural(d.winback.daysAway, 'day')}, and I don't want to fill your inbox with reminders you don't need.`
        : "You haven't trained in a while, and I don't want to fill your inbox with reminders you don't need.",
    ),
    v('o42', () => "Chess comes in seasons. If this isn't a training one, that's fine, and I'd rather ask than keep nudging."),
    v('o43', (d) =>
      d.winback
        ? `It's been ${plural(d.winback.daysAway, 'day')} since your last session, so here's a straight question: do you still want these reminders?`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c41', () => 'Either way, thanks for training with PatternChess.'),
    v('c42', () => 'Either way, good luck in your next game.'),
    v('c43', () => "If something got in the way, I'd like to hear it. Reply to this email and it comes straight to me."),
  ] as VariantPool,
};

export const winbackEn = {
  steps: { 1: step1, 2: step2, 3: step3, 4: step4 },
  /** Branded label per step (step 4 is plain and has none). */
  label: { 1: 'Pick it back up', 2: 'From your games', 3: 'Your progress', 4: '' } as Record<1 | 2 | 3 | 4, string>,
  cta: { 1: 'Train for ten minutes', 2: 'Back to training', 3: 'Pick up where you left off' } as Record<1 | 2 | 3, string>,
  /** Step 4: the pause offer (HTML; hrefs are escaped by the caller). */
  pauseLine: (pauseHref: string) =>
    `If you'd like a break, <a href="${pauseHref}">pause the reminders</a> with one click. Your positions and progress stay exactly as they are, and you can turn reminders back on from your profile any time.`,
  keepLine: (trainHref: string) =>
    `Want to keep getting them? Then there's nothing to do. And if you're up for it, <a href="${trainHref}">ten minutes of training</a> is waiting.`,
};

export type WinbackCopy = typeof winbackEn;
