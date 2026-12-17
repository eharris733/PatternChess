// streak_at_risk copy, English (feature 11). pool[0] of every slot is the
// original copy (s1/p1/o1). Later variants read d.streakFacts (longest
// streak, the streak that banks the next freeze; facts/streak.ts) and return
// null without it. `opener` is HTML (escaped).

import { v, type VariantPool } from '../variants';
import { plural } from '../../templates/format';
import type { EmailData } from '../../templates/types';

/** The banked-freeze sentence (the original copy). */
export function freezeNote(d: EmailData): string {
  return d.streakFreezes > 0
    ? `You have ${plural(d.streakFreezes, 'streak freeze')} banked, so missing today won't end it. Keeping the freeze for a day you really need it is the better move.`
    : 'It ends tonight unless you train today.';
}

/** Shorter: for openers that already say something else. */
function freezeShort(d: EmailData): string {
  return d.streakFreezes > 0 ? 'A banked freeze would cover today. Better to save it for a day you really need it.' : 'It ends tonight unless you train today.';
}

/** Days from tomorrow's streak (after training today) to the next freeze; null = none to earn. */
function toFreeze(d: EmailData): number | null {
  const at = d.streakFacts?.nextFreezeAt;
  return at == null ? null : at - (d.streak + 1);
}

const subject: VariantPool = [
  v('s1', (d) => `Keep your ${d.streak}-day streak alive`),
  v('s2', (d) => (d.streakFacts && d.streakFacts.longest <= d.streak && d.streak >= 3 ? `Today makes ${d.streak + 1}, a new best` : null)),
  v('s3', (d) => (toFreeze(d) === 0 ? 'Train today and bank a streak freeze' : null)),
  v('s4', (d) => `${d.streak} days and counting`),
  v('s5', (d) => {
    const sf = d.streakFacts;
    const gap = sf ? sf.longest - d.streak : 0;
    return sf && gap > 0 && gap <= 3 ? `${plural(gap, 'day')} from your longest streak` : null;
  }),
];

const preheader: VariantPool = [
  v('p1', (d) => `Fix ${plural(d.positionsGoal, 'blunder')}. That's all it takes today.`),
  v('p2', (d) => {
    const n = toFreeze(d);
    return n != null && n > 0 ? `${plural(n + 1, 'more day')} and you bank a streak freeze.` : null;
  }),
  v('p3', () => 'Ten minutes keeps it going.'),
];

const opener: VariantPool = [
  v('o1', (d) => `${d.streak} days in a row. ${freezeNote(d)}`),
  v('o2', (d) => {
    const sf = d.streakFacts;
    if (!sf) return null;
    const best = sf.longest <= d.streak ? ', so every day from here is a new record' : '';
    return `${d.streak} days in a row. Your longest is ${Math.max(sf.longest, d.streak)}${best}. ${freezeShort(d)}`;
  }),
  v('o3', (d) => {
    const n = toFreeze(d);
    if (n == null) return null;
    const freeze = n === 0 ? 'Train today and you bank a streak freeze.' : `Train today and you're ${plural(n, 'day')} from your next streak freeze.`;
    return `${d.streak} days in a row. ${freeze} ${freezeShort(d)}`;
  }),
];

export const streakAtRiskEn = {
  slots: { subject, preheader, opener },
  label: 'Streak check',
  cta: 'Keep the streak',
  /** "Today's plan: <b>…</b>." + the queue. */
  planLine: (plan: string) => `Today's plan: <b>${plan}</b>.`,
  queueLine: (due: number) => (due > 0 ? `${plural(due, 'blunder')} ${due === 1 ? 'is' : 'are'} waiting in your queue.` : ''),
};

export type StreakAtRiskCopy = typeof streakAtRiskEn;
