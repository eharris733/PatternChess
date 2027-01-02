// The leaderboards in #ranks-and-leaderboards: one pinned message with this
// week's standings, edited every hour, and the final top three each Monday.
// Weeks start Monday 00:00 UTC, as on /leaderboards.
//
// Connected members show as their Discord name, everyone else as their chess
// username (what the public board on the landing page shows). Players who hid
// themselves from leaderboards never appear.

import { rankFor } from '../../../src/lib/knightRanks';
import { all, first, run } from './db';
import { call, count, defaultFetch, DiscordError, GOLD, plain, sendMessage, wasRefused, type Fetch } from './discordApi';
import { loadFacts } from './discordLink';
import { knightPicture, LIVE_STREAK_SQL, streakSince } from './knight/card';

const LIVE_KEY = 'live_board';
const LIVE_ROWS = 5;
const FINAL_ROWS = 3;
/** Discord: the message is gone. */
const UNKNOWN_MESSAGE = 10008;

export interface Standing {
  user_id: string;
  name: string;
  value: number;
}

interface Board {
  title: string;
  unit: (n: number) => string;
  rows: Standing[];
}

export function weekStart(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

/** Top players by `values` (SQL giving user_id, value), best first. */
async function top(db: D1Database, values: string, params: string[], limit: number): Promise<Standing[]> {
  const rows = await all<{ user_id: string; value: number; handle: string | null; discord_id: string | null }>(
    db,
    `SELECT p.id AS user_id, v.value, coalesce(nullif(p.lichess_username, ''), nullif(p.chesscom_username, '')) AS handle, d.discord_id
       FROM (${values}) v
       JOIN profiles p ON p.id = v.user_id
       LEFT JOIN discord_links d ON d.user_id = p.id AND d.in_server = 1
      WHERE v.value > 0 AND p.leaderboard_opt_out = 0 AND (handle IS NOT NULL OR d.discord_id IS NOT NULL)
      ORDER BY v.value DESC, p.id LIMIT ${limit}`,
    params,
  );
  return rows.map((r) => ({ user_id: r.user_id, value: r.value, name: r.discord_id ? `<@${r.discord_id}>` : plain(r.handle!) }));
}

const positions = (n: number) => `${count(n)} ${n === 1 ? 'position' : 'positions'}`;

/** Solved and mastered between two instants: the same counts as `metricValues` in functions/_shared/rpc/leaderboard.ts. */
export async function weekBoards(db: D1Database, from: Date, to: Date, limit: number): Promise<Board[]> {
  const span = [from.toISOString(), to.toISOString()];
  const [solved, mastered] = await Promise.all([
    top(db, 'SELECT user_id, sum(blunders_correct) AS value FROM training_sessions WHERE started_at >= ? AND started_at < ? GROUP BY user_id', span, limit),
    top(
      db,
      `SELECT user_id, count(*) AS value FROM blunders
        WHERE cycle_number >= 4 AND times_attempted > 0 AND times_correct * 1.0 / times_attempted >= 0.8
          AND last_drilled_at >= ? AND last_drilled_at < ? GROUP BY user_id`,
      span,
      limit,
    ),
  ]);
  return [
    { title: 'Most solved', unit: positions, rows: solved },
    { title: 'Most mastered', unit: positions, rows: mastered },
  ];
}

async function streakBoard(db: D1Database, now: Date, limit: number): Promise<Board> {
  return {
    title: 'Longest running streaks',
    unit: (n) => `${count(n)} ${n === 1 ? 'day' : 'days'}`,
    rows: await top(db, `SELECT id AS user_id, ${LIVE_STREAK_SQL} AS value FROM profiles`, [streakSince(now)], limit),
  };
}

const field = (b: Board) => ({
  name: b.title,
  value: b.rows.length ? b.rows.map((r, i) => `${i + 1}. ${r.name}: ${b.unit(r.value)}`).join('\n') : 'Nobody yet. First place is open.',
});

const quiet = { allowed_mentions: { parse: [] } };

/** Edits the pinned board, or posts and pins a new one when there is none. */
export async function updateLiveBoard(db: D1Database, webhook: string, bot: string | undefined, now = new Date(), f: Fetch = defaultFetch): Promise<void> {
  const boards = [...(await weekBoards(db, weekStart(now), now, LIVE_ROWS)), await streakBoard(db, now, LIVE_ROWS)];
  const message = {
    embeds: [
      {
        title: 'This week so far',
        url: 'https://patternchess.com/leaderboards',
        description: `Updated <t:${Math.floor(now.getTime() / 1000)}:R>. The week ends Sunday at midnight UTC.`,
        color: GOLD,
        fields: boards.map(field),
      },
    ],
    ...quiet,
  };
  const live = await first<{ value: string }>(db, 'SELECT value FROM discord_state WHERE key = ?', [LIVE_KEY]);
  if (live) {
    try {
      await sendMessage(f, 'update the leaderboard', `${webhook}/messages/${live.value}`, 'PATCH', message);
      return;
    } catch (err) {
      if (!(err instanceof DiscordError && err.code === UNKNOWN_MESSAGE)) throw err;
    }
  }
  const made = (await sendMessage<{ id: string; channel_id: string }>(f, 'post the leaderboard', `${webhook}?wait=true`, 'POST', message))!;
  await run(db, 'INSERT INTO discord_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = ?', [LIVE_KEY, made.id, now.toISOString()]);
  if (bot) await call(f, 'pin the leaderboard', `/channels/${made.channel_id}/pins/${made.id}`, `Bot ${bot}`, { method: 'PUT' });
}

/** On Mondays: last week's top three, once, with the winner's knight. */
export async function postWinners(db: D1Database, webhook: string, now = new Date(), f: Fetch = defaultFetch): Promise<boolean> {
  if (now.getUTCDay() !== 1) return false;
  const end = weekStart(now);
  const start = new Date(end.getTime() - 7 * 86_400_000);
  const key = `winners:${start.toISOString().slice(0, 10)}`;
  if (await first(db, 'SELECT key FROM discord_state WHERE key = ?', [key])) return false;
  const boards = (await weekBoards(db, start, end, FINAL_ROWS)).filter((b) => b.rows.length);
  if (!boards.length) return false;
  const winner = boards[0].rows[0];
  const facts = (await loadFacts(db, [winner.user_id], now)).get(winner.user_id)!;
  const { png } = await knightPicture(db, winner.user_id, rankFor(facts).number);
  const claim = await run(db, 'INSERT INTO discord_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [key, now.toISOString()]);
  if (!claim.changes) return false;
  try {
    await sendMessage(
      f,
      'post the winners',
      webhook,
      'POST',
      {
        embeds: [
          {
            title: "Last week's winners",
            url: 'https://patternchess.com/leaderboards',
            description: `${winner.name} takes the week. A new one has just started.`,
            color: GOLD,
            fields: boards.map(field),
            image: { url: 'attachment://knight.png' },
          },
        ],
        ...quiet,
      },
      png,
    );
  } catch (err) {
    if (wasRefused(err)) await run(db, 'DELETE FROM discord_state WHERE key = ?', [key]);
    throw err;
  }
  return true;
}
