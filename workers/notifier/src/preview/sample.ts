// Sample EmailData for previews and tests: MINIMAL has no feature payloads
// (every template must still render a correct email), FULL fills every
// optional field. When a feature changes its payload type, update FULL here
// so scripts/preview.ts and templates.test.ts keep exercising it.

import type { EmailData } from '../templates/types';

export const SAMPLE_MINIMAL: EmailData = {
  firstName: 'Elliot',
  streak: 12,
  streakFreezes: 1,
  last7: [true, true, true, true, true, true, false],
  dueNow: 23,
  positionsGoal: 10,
  gamesGoal: 1,
  freshBlunders: 5,
  communityElo: 3037,
  locale: 'en',
  localDow: 2,
  variantSeed: '00000000-0000-4000-8000-000000000000|2026-12-01',
};

export const SAMPLE_FULL: EmailData = {
  ...SAMPLE_MINIMAL,
  report: {
    solved: 52,
    attempted: 61,
    minutes: 74,
    activeDays: 6,
    newlyMastered: 4,
    gamesPlayed: 9,
    eloChange: 18,
    leaderboardRank: 7,
    topMotif: 'Missed fork',
  },
  featured: {
    blunderId: 'b-sample',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    playedSan: 'Nc3',
    bestSan: 'Qxf7#',
    moveNumber: 4,
    sideToMove: 'white',
    gameDate: '2026-11-28',
    timeControl: 'Blitz 3+2',
    openingName: 'Italian Game',
    orientation: 'white',
  },
  plan: {
    positions: { goal: 10, due: 23, today: 0 },
    openings: { goal: 3, due: 5, today: 1 },
    endgames: { goal: 2, due: 1, today: 0 },
    lesson: { courseTitle: 'Caro-Kann Foundations', day: 3, title: 'What the Caro-Kann is really about', slug: 'caro-kann-foundations' },
    games: { goal: 1 },
  },
  reportDelta: {
    previous: { solved: 40, attempted: 50, minutes: 60, activeDays: 4, newlyMastered: 2, gamesPlayed: 11 },
    rungsClimbed: 1,
    nextRungAt: 200,
    toNextRung: 38,
    motifSuccess: { motif: 'Missed fork', solved: 9, attempted: 12, prevSolved: 5, prevAttempted: 11 },
    toughest: { blunderId: 'b-tough', fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', misses: 3 },
    personalBests: ['most-solved-week'],
  },
  recent: { gamesYesterday: 4, blundersYesterday: 2, ratingNow: 1532, ratingWeekAgo: 1510, timeControl: 'blitz' },
  streakFacts: { longest: 30, nextFreezeAt: 14, freezeUsedOn: '2026-11-30', freezeDays: 1 },
  winback: { step: 2, daysAway: 5, queueNow: 31, queueWhenLeft: 18, nearMastery: 4, nearMasteryDue: 2, newSinceLeft: 6, mastered: 14 },
  milestone: { id: 'streak-30', kind: 'streak', label: '30-day streak', detail: '30 days of training in a row.', rarityPct: 4, count: 30, nextAt: 100 },
  lesson: {
    courseTitle: 'Caro-Kann Foundations',
    creatorName: 'Hanging Pawns',
    creatorUrl: 'https://www.youtube.com/@HangingPawns',
    day: 2,
    title: 'Advance, Fantasy, Exchange and Panov',
    takeaway: "White's main ways to sidestep the Classical lines are 3.e5, 3.f3 and the exchange on d5. Each one hands you a different pawn structure, and the structure tells you the plan.",
    matchingMistakes: 6,
    slug: 'caro-kann-foundations',
    mistakesScope: 'opening',
    totalDays: 5,
  },
  note: {
    body: 'Forks were your theme this week: 9 of 12 solved on the first try, and the misses were all in the endgame. Next week, play out one endgame a day before your positions, so the king walks feel familiar.',
    source: 'claude',
  },
  nearbyEvents: {
    stateName: 'Massachusetts',
    items: [{ title: 'MCC Monthly Swiss', when: 'Rd 1 of 4 · Thu, Dec 3 · 7:30 PM', where: 'MetroWest Chess Club · Framingham', url: 'https://events.patternchess.com/events/41' }],
    seeAllUrl: 'https://events.patternchess.com/ma',
  },
};
