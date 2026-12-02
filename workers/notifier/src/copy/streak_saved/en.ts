// streak_saved copy, English (feature 11): "a streak freeze kept your
// streak", the day after freezes were spent (rules/streak_saved.ts). pool[0]
// of every slot renders without d.streakFacts; later variants use it
// (freezeUsedOn, freezeDays, longest, nextFreezeAt). `opener`/`closer` are HTML.

import { v, type VariantPool } from '../variants';
import { plural } from '../../templates/format';
import type { EmailData } from '../../templates/types';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The weekday a single freeze covered: the day before it was spent. Null unless exactly one. */
export function coveredWeekday(d: EmailData): string | null {
  const sf = d.streakFacts;
  const m = sf?.freezeUsedOn ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(sf.freezeUsedOn) : null;
  if (!m || (sf?.freezeDays ?? 1) !== 1) return null;
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1));
  return Number.isNaN(day.getTime()) ? null : WEEKDAYS[day.getUTCDay()];
}

const days = (d: EmailData) => Math.max(1, d.streakFacts?.freezeDays ?? 1);
/** Trained today already (last7 ends with today). */
const trainedToday = (d: EmailData) => d.last7[d.last7.length - 1] === true;

const subject: VariantPool = [
  v('s1', (d) => `A streak freeze kept your ${d.streak}-day streak`),
  v('s2', (d) => (coveredWeekday(d) ? `Your streak made it through ${coveredWeekday(d)}` : null)),
  v('s3', (d) => `Streak saved: ${d.streak} days and counting`),
];

const preheader: VariantPool = [
  v('p1', (d) => (trainedToday(d) ? "You've trained today, so it's growing again." : 'Train today and the streak keeps growing.')),
  v('p2', (d) => (d.streakFreezes > 0 ? `${plural(d.streakFreezes, 'freeze')} still in the bank.` : null)),
  v('p3', (d) => (d.streakFacts?.nextFreezeAt ? `You earn your next freeze at ${d.streakFacts.nextFreezeAt} days.` : null)),
];

const opener: VariantPool = [
  v('o1', (d) =>
    days(d) === 1
      ? 'You missed a day, so a streak freeze covered it.'
      : `You missed ${days(d)} days, so ${days(d)} streak freezes covered them.`,
  ),
  v('o2', (d) => {
    const day = coveredWeekday(d);
    return day ? `${day} went by without training, and a streak freeze covered it. Your streak is <b>${d.streak} days</b> and counting.` : null;
  }),
  v('o3', (d) =>
    d.streakFacts
      ? `Your <b>${d.streak}-day streak</b> is still alive: ${days(d) === 1 ? 'a freeze covered the day you missed' : `${days(d)} freezes covered the days you missed`}.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Freezes are there for the days life gets in the way. That is what this one was for.'),
  v('c2', (d) => {
    const longest = d.streakFacts?.longest;
    if (!longest) return null;
    return longest <= d.streak ? 'This is your longest streak yet.' : `Your longest streak is ${longest} days. ${plural(longest - d.streak, 'day')} to go to match it.`;
  }),
  v('c3', (d) => (days(d) === 1 ? 'One missed day is a blip. The streak is what you do next.' : null)),
];

export const streakSavedEn = {
  slots: { subject, preheader, opener, closer },
  label: 'Streak saved',
  cta: 'Keep the streak',
  /** "1 freeze left." + where the next comes from + today's ask. */
  status: (d: EmailData): string => {
    const left = d.streakFreezes > 0 ? `${plural(d.streakFreezes, 'freeze')} left.` : 'That was your last one.';
    const next = d.streakFacts?.nextFreezeAt ? ` You earn the next one at ${d.streakFacts.nextFreezeAt} days.` : '';
    const today = trainedToday(d) ? " You've already trained today, so it's growing again." : ' Train today and the streak keeps going.';
    return `${left}${next}${today}`;
  },
};

export type StreakSavedCopy = typeof streakSavedEn;
