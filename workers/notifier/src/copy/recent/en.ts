// Feature 9 copy, English: one short reaction to the latest games
// (templates/sections/recent.ts picks which). Strings are HTML, numbers are
// formatted by the caller. No guilt on a rough day, and nothing at all for a
// rating drop.

export const recentEn = {
  /** time_category → the word used in "your blitz rating". */
  timeControl: {
    bullet: 'bullet',
    blitz: 'blitz',
    rapid: 'rapid',
    classical: 'classical',
    daily: 'daily',
    correspondence: 'correspondence',
  } as Record<string, string>,
  /** Several blunders yesterday. */
  roughDay: (blunders: string, games: string) =>
    `Yesterday was a rough one: ${blunders} in ${games}. Each of those is now a position from your own play, and drilling them is how they stop showing up.`,
  /** Rating up this week in the most-played time control. */
  ratingUp: (tc: string, gain: string, now: string) =>
    `Your ${tc} rating is up <b>${gain}</b> this week, to ${now}. The training is showing up in your games.`,
  /** Both: a rough day yesterday, the rating still up on the week. */
  roughButUp: (blunders: string, games: string, tc: string, gain: string) =>
    `Yesterday was a rough one: ${blunders} in ${games}. Your ${tc} rating is still up <b>${gain}</b> on the week, and those positions are in your queue now.`,
  blunder: ['blunder', 'blunders'] as const,
  game: ['game', 'games'] as const,
};

export type RecentCopy = typeof recentEn;
