// Day-of-week lines (feature 10), English. Keyed by ISO day of week
// (1 = Monday … 7 = Sunday). An empty list means "nothing worth saying
// today": dayLine() returns null and the section is left out. Several lines
// for one day rotate by player and date (sections/day.ts), so a Monday
// doesn't read the same every week.
//
// `subject` builds a day-flavoured subject from today's blunder count, or
// null on days without one. Keep every subject under 70 characters with a
// three-digit count.

import { plural } from '../../templates/format';

export const dayEn = {
  lines: {
    1: [
      'New week. A short session today sets the pace for the other six days.',
      "It's Monday, the easiest day to start a run. Today's blunders are a good first step.",
    ],
    2: [],
    3: ['Midweek. If the last couple of days got away from you, today is a clean place to pick it back up.'],
    4: [],
    5: [
      "Friday. If there are games in your weekend, fixing today's blunders is the warm-up.",
      'The weekend is when most games get played. Clear the queue today and play them with the patterns fresh.',
    ],
    6: [
      "Saturday is a good day for a longer game. Anything you miss in it becomes a blunder to fix.",
    ],
    7: ['Last day of the week. Train today and the week ends on a session.'],
  } as Partial<Record<number, string[]>>,
  subject: {
    1: (positions: number) => `New week: fix ${plural(positions, 'blunder')} to start it`,
    5: (positions: number) => `Fix ${plural(positions, 'blunder')} before the weekend's games`,
    7: (positions: number) => `Close out the week by fixing ${plural(positions, 'blunder')}`,
  } as Partial<Record<number, (positions: number) => string>>,
};

export type DayCopy = typeof dayEn;
