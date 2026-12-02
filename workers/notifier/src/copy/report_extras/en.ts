// Features 3 + 6 copy, English: the weekly report's personal note and its
// week-over-week section (templates/sections/report.ts). Strings returned by
// functions are HTML unless marked text; numbers come in formatted.

import type { PersonalBestId } from '../../facts/reportMath';

export const reportExtrasEn = {
  /** Feature 3: the label above the note. */
  noteLabel: 'Notes on your week',

  /** Feature 6: the deltaStats table. */
  deltaCaption: 'Change vs the week before',
  rows: {
    days: 'Days trained',
    solved: 'Positions solved',
    mastered: 'Newly mastered',
    games: 'Games played',
    minutes: 'Time training',
    rating: 'Rating change',
    rank: 'Weekly leaderboard',
  },
  daysValue: (n: string) => `${n} of 7`,
  solvedValue: (solved: string, attempted: string) => `${solved} of ${attempted}`,
  minutesValue: (n: string) => `${n} min`,

  /** Personal bests, as the end of "New personal best: …". */
  personalBest: {
    'most-solved-week': 'the most positions you have solved in a week',
    'most-active-days': 'the most days you have trained in a week',
    'most-minutes-week': 'the most time you have trained in a week',
  } satisfies Record<PersonalBestId, string>,
  personalBests: (items: string[]) =>
    items.length === 1
      ? `<b>New personal best:</b> ${items[0]}.`
      : `<b>New personal bests:</b> ${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}.`,

  /** Path rungs climbed; `pathLink` wraps the words "your path". */
  rungs: (climbed: number, pathLink: (words: string) => string, toNext: string | null, nextAt: string | null) =>
    `You climbed ${climbed === 1 ? 'a rung' : `${climbed} rungs`} on ${pathLink('your path')} this week.` +
    (toNext && nextAt ? ` The next one opens at ${nextAt} positions, ${toNext} to go.` : ' That was the top rung.'),

  /** The most-drilled motif's first-try success this week. */
  motif: (label: string, solved: string, attempted: string) =>
    `Most-drilled pattern: <b>${label}</b>, ${solved} of ${attempted} solved on the first try.`,

  /** The toughest position (board caption, text). */
  toughestCaption: (misses: string) => `Your toughest position this week: missed ${misses} times so far. Give it one more look.`,
  toughestAlt: 'The position you missed most this week',
  toughestLink: 'Try it again',
};

export type ReportExtrasCopy = typeof reportExtrasEn;
