// Feature 9: the latest games (EmailData.recent) for daily_plan and
// streak_at_risk: games and new blunders yesterday in the player's local
// time, and the rating now vs a week ago in the most-played rated time
// control (the same bucket rule as reportData's Elo change: the (platform,
// time category) with the most rated games in the last 7 days, first vs last
// rating, at least 2 games). Two batched statements per chunk of players.
import { localTime } from '../rules/time';
import type { RecentGames } from '../templates/types';
import { allForUsers } from './batch';
import { localMidnightUtc } from './localDay';
import { ratingTrend, type RatedGame } from './reportMath';
import type { ContentLoader } from './types';

const DAY = 86_400_000;

export interface RecentGameRow extends RatedGame {
  user_id: string;
  played_at: string;
}

interface BlunderRow {
  user_id: string;
  played_at: string;
}

function groupBy<T extends { user_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.user_id);
    if (list) list.push(r);
    else out.set(r.user_id, [r]);
  }
  return out;
}

export const recentLoader: ContentLoader<'recent'> = {
  field: 'recent',
  kinds: ['daily_plan', 'streak_at_risk'],
  async load(db, rows, now) {
    const ids = rows.map((r) => r.userId);
    const nowIso = now.toISOString();
    const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
    // A local "yesterday" starts at most ~2 days back (UTC+14 just before midnight).
    const since = new Date(now.getTime() - 3 * DAY).toISOString();
    const [games, blunders] = await Promise.all([
      allForUsers<RecentGameRow>(
        db,
        ids,
        (ph) => `SELECT user_id, played_at, rated, user_rating, platform, time_control, username FROM games
                 WHERE played_at >= ? AND played_at < ? AND user_id IN (${ph})
                 ORDER BY played_at, id`,
        [weekAgo, nowIso],
      ),
      allForUsers<BlunderRow>(
        db,
        ids,
        (ph) => `SELECT b.user_id, g.played_at FROM blunders b JOIN games g ON g.id = b.game_id
                 WHERE g.played_at >= ? AND g.played_at < ? AND b.kind IN ('tactic', 'endgame')
                   AND b.retired_at IS NULL AND b.user_id IN (${ph})`,
        [since, nowIso],
      ),
    ]);
    const gamesBy = groupBy(games);
    const blundersBy = groupBy(blunders);

    const out = new Map<string, RecentGames>();
    for (const r of rows) {
      const lt = localTime(now, r.facts.timezone);
      const from = new Date(localMidnightUtc(lt.yesterday, lt.tz)).toISOString();
      const to = new Date(localMidnightUtc(lt.today, lt.tz)).toISOString();
      const yesterday = (iso: string) => iso >= from && iso < to;
      const mine = gamesBy.get(r.userId) ?? [];
      out.set(r.userId, {
        gamesYesterday: mine.filter((g) => yesterday(g.played_at)).length,
        blundersYesterday: (blundersBy.get(r.userId) ?? []).filter((b) => yesterday(b.played_at)).length,
        ...ratingTrend(mine),
      });
    }
    return out;
  },
};
