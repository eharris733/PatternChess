// weekly_report copy, English. Sent on the player's local Sunday to anyone who
// has trained (rules/weekly_report.ts). Data: d.report (this week), and when
// loaded d.reportDelta (last week, feature 6), d.streakFacts (feature 11) and
// d.note (feature 3, its own section).
//
// Slots (subject/preheader plain text; the rest HTML, already escaped):
//   subject, preheader
//   headline   first paragraph (h1 = the original headline)
//   motif      the top-motif line; '' when the week had no top motif
//   community  the community Elo line (k1 = the original)
//   closer     a last line before the CTA (new in v2)
// Fixed: label, cta, stats labels.
//
// The stats table (or feature 6's delta table) already shows the numbers,
// so the lines here pick one fact and say something about it.

import { v, type VariantPool } from '../variants';
import { esc, num, plural } from '../../templates/format';
import { fit, lowerFirst } from '../snippets';
import type { EmailData, WeeklyReport } from '../../templates/types';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

export const EMPTY_REPORT: WeeklyReport = {
  solved: 0,
  attempted: 0,
  minutes: 0,
  activeDays: 0,
  newlyMastered: 0,
  gamesPlayed: 0,
  eloChange: null,
  leaderboardRank: null,
  topMotif: null,
};

const rep = (d: EmailData): WeeklyReport => d.report ?? EMPTY_REPORT;

/** The original headline (h1), also the original preheader (p1). */
function originalHeadline(d: EmailData): string {
  const r = rep(d);
  return r.activeDays >= 5
    ? `${r.activeDays} days out of 7. That's what consistency looks like.`
    : r.activeDays > 0
      ? `${r.activeDays} ${r.activeDays === 1 ? 'day' : 'days'} of training this week. Next week, aim for one more.`
      : 'A quiet week. One session is enough to get going again.';
}

const subject: VariantPool = [
  v('s1', (d) => `Your week: ${plural(rep(d).solved, 'position')} solved, ${d.streak}-day streak`),
  v('s2', (d) => {
    const prev = d.reportDelta?.previous;
    const r = rep(d);
    return prev && r.solved > prev.solved && prev.solved > 0 ? `${r.solved} solved this week, up from ${prev.solved}` : null;
  }),
  v('s3', (d) => (rep(d).activeDays > 0 ? `${rep(d).activeDays} of 7 days trained this week` : null)),
  v('s4', (d) =>
    rep(d).newlyMastered > 0
      ? `${plural(rep(d).newlyMastered, 'position')} mastered this week`
      : null,
  ),
  v('s5', (d) => {
    const r = rep(d);
    return r.eloChange != null && r.eloChange > 0 ? `Your week: +${r.eloChange} rating, ${plural(r.solved, 'position')} solved` : null;
  }),
  v('s6', (d) => {
    const m = rep(d).topMotif;
    return m ? fit(`This week's most common slip: ${lowerFirst(m)}`, SUBJECT_MAX) : null;
  }),
  v('s7', (d) =>
    d.reportDelta?.personalBests.includes('most-solved-week') && rep(d).solved > 0
      ? `Your best week yet: ${plural(rep(d).solved, 'position')} solved`
      : null,
  ),
  v('s8', (d) => (rep(d).activeDays === 0 ? 'A quiet week. Your positions kept their place' : null)),
];

const preheader: VariantPool = [
  v('p1', (d) => originalHeadline(d)),
  v('p2', (d) => {
    const r = rep(d);
    return r.minutes > 0 && r.activeDays > 0
      ? `${plural(r.minutes, 'minute')} over ${plural(r.activeDays, 'day')}. Here's what came of it.`
      : null;
  }),
  v('p3', (d) => {
    const r = rep(d);
    return r.attempted > 0 ? fit(`${r.solved} of ${r.attempted} positions solved this week. Here's the rest.`, PREHEADER_MAX) : null;
  }),
  v('p4', (d) => (rep(d).gamesPlayed > 0 ? `${plural(rep(d).gamesPlayed, 'game')} played this week. Here's how the training went.` : null)),
  v('p5', () => 'Your week in numbers, and one thing to look for in your next game.'),
];

const headline: VariantPool = [
  v('h1', (d) => originalHeadline(d)),
  v('h2', (d) =>
    rep(d).activeDays >= 5
      ? `You trained on ${rep(d).activeDays} days this week. Little and often is how patterns stick.`
      : null,
  ),
  v('h3', (d) => {
    const r = rep(d);
    const prev = d.reportDelta?.previous;
    if (!prev || r.activeDays <= 0 || r.activeDays >= 5) return null;
    if (r.activeDays > prev.activeDays)
      return `${plural(r.activeDays, 'day')} of training this week, up from ${prev.activeDays}. Heading the right way.`;
    if (r.activeDays < prev.activeDays)
      return `${plural(r.activeDays, 'day')} of training this week, after ${prev.activeDays} the week before. Next week, aim to match it.`;
    return `${plural(r.activeDays, 'day')} of training, same as last week. Steady. One more day next week moves it up.`;
  }),
  v('h4', (d) =>
    rep(d).activeDays === 0
      ? 'Nothing logged this week. Your positions kept their place in the queue, and one session picks it straight back up.'
      : null,
  ),
  v('h5', (d) => {
    const r = rep(d);
    const prev = d.reportDelta?.previous;
    const diff = prev ? r.solved - prev.solved : 0;
    return prev && diff > 0 ? `<b>${plural(r.solved, 'position')}</b> solved this week, ${diff} more than last week.` : null;
  }),
  v('h6', (d) =>
    d.streak >= 7 && rep(d).activeDays > 0
      ? `You go into next week on a <b>${d.streak}-day streak</b>. One session tomorrow keeps the run going.`
      : null,
  ),
];

const motif: VariantPool = [
  v('m1', (d) =>
    rep(d).topMotif
      ? `Your most common blunder this week: <b>${esc(rep(d).topMotif!)}</b>. Look for it in your next game.`
      : '',
  ),
  v('m2', (d) =>
    rep(d).topMotif
      ? `<b>${esc(rep(d).topMotif!)}</b> came up more than anything else this week. Before each move in your next game, check for it.`
      : null,
  ),
  v('m3', (d) =>
    rep(d).topMotif
      ? `One pattern led this week's new blunders: <b>${esc(rep(d).topMotif!)}</b>. Your queue keeps bringing those back until you spot them first.`
      : null,
  ),
];

const community: VariantPool = [
  v('k1', (d) => `Across PatternChess, players have gained <b>${num(d.communityElo)} Elo</b> so far. Keep adding to it.`),
  v('k2', (d) => `Players on PatternChess have gained <b>${num(d.communityElo)} Elo</b> between them so far.`),
  v('k3', (d) => `The running total for every PatternChess player: <b>${num(d.communityElo)} Elo</b> gained so far.`),
];

const closer: VariantPool = [
  v('c1', () => 'See you next Sunday.'),
  v('c2', () => 'Tomorrow is Monday. A short session sets the pace for the week.'),
  v('c3', (d) => {
    const s = d.streakFacts;
    return s && d.streak > 0 && s.longest > d.streak
      ? `Your longest streak is ${s.longest} days. ${plural(s.longest - d.streak, 'more day')} and you've matched it.`
      : null;
  }),
  v('c4', (d) => {
    const at = d.streakFacts?.nextFreezeAt;
    return at != null && d.streak > 0 && at > d.streak
      ? `${plural(at - d.streak, 'more day')} and you earn another streak freeze.`
      : null;
  }),
  v('c5', (d) =>
    rep(d).gamesPlayed > 0 ? 'Played a game this week you were proud of? Reply and tell me about it.' : null,
  ),
];

export const weeklyReportEn = {
  slots: { subject, preheader, headline, motif, community, closer },
  label: 'Your week in chess',
  cta: 'See your dashboard',
  stats: {
    daysTrained: 'Days trained',
    /** "6 of 7" */
    daysValue: (n: number) => `${n} of 7`,
    solved: 'Positions solved',
    /** "52 of 61" */
    solvedValue: (solved: number, attempted: number) => `${solved} of ${attempted}`,
    mastered: 'Newly mastered',
    games: 'Games played',
    time: 'Time training',
    /** "74 min" */
    minutesValue: (n: number) => `${n} min`,
    rating: 'Rating change',
    leaderboard: 'Weekly leaderboard',
  },
};

export type WeeklyReportCopy = typeof weeklyReportEn;
