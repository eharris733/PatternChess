// Feature 9: react to the latest games from d.recent, in daily_plan and
// streak_at_risk. One short paragraph:
//   rating up   the most-played rated time control gained >= RATING_GAIN_MIN
//               this week (first vs last rated game in 7 days)
//   rough day   >= ROUGH_DAY_BLUNDERS new blunders from yesterday's games
//   both        one paragraph that says both
// Nothing when no games were played yesterday (local time), on a rating
// drop, or on an ordinary day. Words: copy/recent/<locale>.ts.
import { recentCopy } from '../../copy/recent';
import type { Block } from '../blocks';
import { num } from '../format';
import type { EmailData } from '../types';

/** New blunders from yesterday's games that make it "a rough day". */
export const ROUGH_DAY_BLUNDERS = 3;
/** Smallest weekly rating gain worth a line. */
export const RATING_GAIN_MIN = 10;

export function recentLine(d: EmailData): string | null {
  const r = d.recent;
  if (!r || r.gamesYesterday <= 0) return null;
  const { copy } = recentCopy(d.locale);
  const count = (n: number, [one, many]: readonly [string, string]) => `${num(n)} ${n === 1 ? one : many}`;
  const gain = r.ratingNow != null && r.ratingWeekAgo != null ? r.ratingNow - r.ratingWeekAgo : null;
  const tc = r.timeControl ? (copy.timeControl[r.timeControl] ?? r.timeControl.toLowerCase()) : null;
  const up = gain != null && tc != null && r.ratingNow != null && gain >= RATING_GAIN_MIN ? { tc, gain: String(gain), now: String(r.ratingNow) } : null;
  const rough = r.blundersYesterday >= ROUGH_DAY_BLUNDERS;
  const blunders = count(r.blundersYesterday, copy.blunder);
  const games = count(r.gamesYesterday, copy.game);
  if (up && rough) return copy.roughButUp(blunders, games, up.tc, up.gain);
  if (up) return copy.ratingUp(up.tc, up.gain, up.now);
  if (rough) return copy.roughDay(blunders, games);
  return null;
}

export function recentSection(d: EmailData): Block[] {
  const line = recentLine(d);
  return line ? [{ kind: 'p', html: line }] : [];
}
