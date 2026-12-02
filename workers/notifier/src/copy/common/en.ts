// Shared English strings: greeting, sign-off, the footer every email carries
// (CAN-SPAM postal address included), the plan sentence (format.ts planLine)
// and the labels inside shared blocks (blocks.ts: streak, events). es/pt
// copies sit next to this file (es.ts, pt.ts), typed CommonCopy, and register
// in copy/common/index.ts.
//
// Nouns that take a count are [singular, plural] pairs for
// format.ts countOf(n, pair, locale).

type Pair = [one: string, many: string];

export const commonEn = {
  /** "Hi Ada," / "Hi," (the name arrives already escaped). */
  greeting: (name: string | null) => (name ? `Hi ${name},` : 'Hi,'),
  signOff: 'Elliot',
  footerWhy: "You're getting this because training reminders are on for your PatternChess account.",
  /** HTML footer: "<settings link> or <unsubscribe link>." */
  footerSettingsLink: 'Choose which emails you get',
  footerJoin: 'or',
  footerUnsubscribeLink: 'unsubscribe in one click',
  /** Plain-text footer labels. */
  footerSettingsText: 'Choose which emails you get',
  footerUnsubscribeText: 'Unsubscribe',
  postalAddress: 'EH Solutions LLC, 2592 Mass Ave, Cambridge, MA 02140',

  /** format.ts planLine: "train 10 positions, then play 1 game". */
  plan: {
    train: (positions: string) => `train ${positions}`,
    play: (games: string) => `play ${games}`,
    then: ', then ',
  },
  nouns: {
    position: ['position', 'positions'] as Pair,
    game: ['game', 'games'] as Pair,
    day: ['day', 'days'] as Pair,
  },

  /** blocks.ts labels. */
  blocks: {
    /** Next to the big streak number: "12  DAY STREAK". */
    dayStreak: (_days: number) => 'day streak',
    streakFreeze: ['streak freeze', 'streak freezes'] as Pair,
    /** "1 streak freeze banked: …" (`freezes` = the formatted count + noun, n = the count). */
    freezesBanked: (_n: number, freezes: string) => `${freezes} banked: miss a day and your streak survives.`,
    /** Plain-text streak line (`freezes` = formatted count + blocks.freeze noun, null = none). */
    streakText: (days: number, freezes: string | null) => `Streak: ${days} days${freezes ? ` (${freezes} banked)` : ''}`,
    freeze: ['freeze', 'freezes'] as Pair,
    eventsTitle: 'Events near you',
    eventsIntro: (place: string) => `Over-the-board tournaments in ${place} in the next two weeks.`,
    eventsAll: (place: string) => `All ${place} tournaments`,
  },
};

export type CommonCopy = typeof commonEn;
