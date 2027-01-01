/**
 * Leaderboards + landing-page social proof (ported from the Postgres RPCs
 * `leaderboard`, `public_leaderboard`, `landing_stats`, `supporter_badge`).
 *
 * - `leaderboard.get`    (user)   top N + the caller's own row for one metric × window.
 * - `leaderboard.public` (public) landing "This week" top 5, cached 1 h in public_leaderboard_cache.
 * - `landing.stats`      (public) positions reviewed + Elo gained, cached 6 h in landing_stats_cache.
 *
 * Public payloads carry chess handles / display names only — never emails or ids.
 * The Postgres versions took an advisory lock while recomputing; here two
 * concurrent misses both recompute and the last upsert wins (harmless).
 */
import { badRequest, publicRpc, userRpc, type RpcRegistry } from './core';
import { rankFor } from '../../../src/lib/ranks';
import { generatedHandle, publicName } from '../../../src/lib/publicName';

export { generatedHandle };
import { all, chunk, first, nowIso, placeholders, run } from '../db';
import { usersWithAppleSubscription } from '../appleIap';
import { usersWithActiveGrant } from '../supporterGrants';
import { lifetimeBaronsAmong } from '../baronOffers';
import { resolveAvatar, type AvatarParts } from '../../../src/lib/avatar';
import { shownLoadouts } from '../earnedGear';

export type LeaderboardMetric = 'gold' | 'solved' | 'mastered' | 'elo' | 'streak' | 'openings' | 'endgames';
export type LeaderboardWindow = 'all' | 'week';
export type SupporterBadge = 'supporter' | 'early';

/** Ledger reasons left out of this week's Richest: one-off purses, not play. */
export const WEEK_EXCLUDED_GOLD = ['backpay', 'rank', 'achievement', 'baron_bonus', 'manual'] as const;

const METRICS: readonly LeaderboardMetric[] = ['gold', 'solved', 'mastered', 'elo', 'streak', 'openings', 'endgames'];
const WINDOWS: readonly LeaderboardWindow[] = ['all', 'week'];

/** Supporter perks run while the subscription is in one of these (functions/_shared/supporters.ts PERK_STATUSES). */
const PERK_STATUSES = ['active', 'trialing', 'past_due'];

export const LANDING_STATS_TTL_MS = 6 * 3600_000;
export const PUBLIC_LEADERBOARD_TTL_MS = 3600_000;

// --- pure helpers ------------------------------------------------------------

/** A JSON TEXT column read without decodeRow (raw SELECT): parsed, or null. */
function parseJson(v: string | null): unknown {
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/** Monday 00:00 UTC of `now`'s ISO week (Postgres `date_trunc('week', now())` in a UTC session). */
export function isoWeekStart(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d;
}

/** `supporter_badge(uid)`: 'supporter' while perks run, 'early' once supported, else null. */
export function supporterBadge(row: { status: string | null; first_supported_at: string | null } | undefined): SupporterBadge | null {
  if (!row) return null;
  if (row.status && PERK_STATUSES.includes(row.status)) return 'supporter';
  if (row.first_supported_at) return 'early';
  return null;
}

/**
 * Public label: lichess → chess.com → a generated "Knight 1234". Never the
 * display name: that is the email's local part for email sign-ups and the full
 * Google name for Google ones (2026-12-30 audit), and the board promises chess
 * usernames only.
 */
export function publicLabel(p: { id: string; lichess_username: string | null; chesscom_username: string | null }): string {
  return publicName({ id: p.id, lichess: p.lichess_username, chesscom: p.chesscom_username });
}

export interface Ranked<T> {
  rank: number;
  item: T;
}

/**
 * `rank() over (order by value desc, user_id)`: the user id tie-break makes
 * every key unique, so rank = 1-based position. Rows with value ≤ 0 drop out.
 */
export function rankByValue<T extends { user_id: string; value: number }>(rows: readonly T[]): Ranked<T>[] {
  return rows
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || (a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0))
    .map((item, i) => ({ rank: i + 1, item }));
}

export interface RecentGame {
  played_at: string;
  user_rating: number;
  category: string | null;
}

/**
 * public_leaderboard's rating pick over a player's last 50 rated games on
 * their platform (newest first): the most-played category (ties → the one
 * played most recently), then the newest rating in it.
 */
export function mainCategoryRating(games: readonly RecentGame[]): { category: string; rating: number } | null {
  const byCat = new Map<string, { n: number; last: string; rating: number }>();
  for (const g of games) {
    if (!g.category) continue;
    const cur = byCat.get(g.category);
    if (!cur) byCat.set(g.category, { n: 1, last: g.played_at, rating: g.user_rating });
    else {
      cur.n += 1;
      if (g.played_at > cur.last) {
        cur.last = g.played_at;
        cur.rating = g.user_rating;
      }
    }
  }
  let best: { category: string; n: number; last: string; rating: number } | null = null;
  for (const [category, v] of byCat) {
    if (!best || v.n > best.n || (v.n === best.n && v.last > best.last)) best = { category, ...v };
  }
  return best ? { category: best.category, rating: best.rating } : null;
}

// --- shared queries ----------------------------------------------------------

/**
 * Elo gained per user: per (user, platform, time category) series of rated
 * lichess/chess.com games played after joining (and after `since`), the
 * positive latest − first rating delta when the series has ≥ 3 games
 * (MIN_POINTS_PER_SERIES in useRatingProgress.ts). Same rule as the old
 * landing_stats() / leaderboard('elo').
 */
export async function eloGainedByUser(db: D1Database, since: string): Promise<Map<string, number>> {
  const rows = await all<{ user_id: string; value: number }>(
    db,
    `WITH rg AS (
       SELECT g.user_id, g.platform, g.time_category AS category, g.played_at, g.user_rating
       FROM games g JOIN profiles p ON p.id = g.user_id
       WHERE g.rated = 1 AND g.user_rating IS NOT NULL AND g.played_at IS NOT NULL
         AND g.platform IN ('lichess', 'chess.com') AND g.time_category IS NOT NULL
         AND g.played_at >= max(coalesce(p.created_at, ''), ?)
     ),
     ordered AS (
       SELECT user_id, platform, category, user_rating,
         row_number() OVER (PARTITION BY user_id, platform, category ORDER BY played_at ASC)  AS rn_first,
         row_number() OVER (PARTITION BY user_id, platform, category ORDER BY played_at DESC) AS rn_last
       FROM rg
     ),
     buckets AS (
       SELECT user_id,
         max(CASE WHEN rn_first = 1 THEN user_rating END) AS first_rating,
         max(CASE WHEN rn_last = 1 THEN user_rating END)  AS latest_rating,
         count(*) AS n
       FROM ordered GROUP BY user_id, platform, category
     )
     SELECT user_id, sum(max(latest_rating - first_rating, 0)) AS value
     FROM buckets WHERE n >= 3 GROUP BY user_id`,
    [since],
  );
  return new Map(rows.map((r) => [r.user_id, Number(r.value) || 0]));
}

/**
 * supporter_badge() for many users at once. A running supporter grant (the
 * referral reward, functions/_shared/supporterGrants.ts) counts as perks, so
 * it shows the 'supporter' mark too.
 */
export async function supporterBadges(db: D1Database, userIds: readonly string[]): Promise<Map<string, SupporterBadge | null>> {
  const out = new Map<string, SupporterBadge | null>();
  const unique = [...new Set(userIds)];
  for (const ids of chunk(unique, 90)) {
    const rows = await all<{ user_id: string; status: string | null; first_supported_at: string | null }>(
      db,
      `SELECT user_id, status, first_supported_at FROM supporters WHERE user_id IN (${placeholders(ids.length)})`,
      ids,
    );
    for (const r of rows) out.set(r.user_id, supporterBadge(r));
  }
  for (const id of await usersWithActiveGrant(db, unique)) out.set(id, 'supporter');
  for (const id of await usersWithAppleSubscription(db, unique)) if (!out.get(id)) out.set(id, 'supporter');
  for (const id of await lifetimeBaronsAmong(db, unique)) out.set(id, 'supporter');
  return out;
}

async function metricValues(
  db: D1Database,
  metric: LeaderboardMetric,
  win: LeaderboardWindow,
  since: string,
): Promise<Map<string, number>> {
  const week = win === 'week';
  const toMap = (rows: { user_id: string; value: number | null }[]) =>
    new Map(rows.map((r) => [r.user_id, Number(r.value) || 0]));
  // Openings / endgames this week: items whose latest review since Monday was
  // solved (per-kind counts aren't logged per session).
  const solvedItem = `CASE WHEN last_drilled_at >= ?2 AND last_drill_failed = 0 AND times_correct > 0 THEN 1 ELSE 0 END`;
  switch (metric) {
    case 'gold':
      // "Richest": gold earned (every positive ledger row, a Baron's double
      // included); spending is a negative row, so it never lowers a place.
      // This week counts only gold earned by playing (audit 3.15): one-off
      // purses (back-pay, rank catch-up, achievements, the Baron welcome) are
      // stamped the day they're paid and would bury a newcomer.
      return toMap(
        await all(
          db,
          `SELECT user_id, sum(amount) AS value FROM gold_ledger
           WHERE amount > 0 AND (?1 = 0 OR (created_at >= ?2 AND reason NOT IN (${WEEK_EXCLUDED_GOLD.map(() => '?').join(', ')})))
           GROUP BY user_id`,
          [week ? 1 : 0, since, ...WEEK_EXCLUDED_GOLD],
        ),
      );
    case 'solved':
      return toMap(
        week
          ? await all(db, `SELECT user_id, sum(blunders_correct) AS value FROM training_sessions WHERE started_at >= ? GROUP BY user_id`, [since])
          : await all(db, `SELECT user_id, sum(times_correct) AS value FROM blunders WHERE user_id IS NOT NULL GROUP BY user_id`),
      );
    case 'mastered':
      // Same rule as getBlunderStats().mastered: whole ladder (cycle ≥ 4) and ≥ 80% recall.
      return toMap(
        await all(
          db,
          `SELECT user_id, count(*) AS value FROM blunders
           WHERE cycle_number >= 4 AND times_attempted > 0 AND times_correct * 1.0 / times_attempted >= 0.8
             AND (?1 = 0 OR last_drilled_at >= ?2)
           GROUP BY user_id`,
          [week ? 1 : 0, since],
        ),
      );
    case 'openings':
      return toMap(
        await all(
          db,
          `SELECT user_id, CASE WHEN ?1 = 1 THEN sum(${solvedItem}) ELSE sum(times_correct) END AS value
           FROM blunders WHERE kind = 'opening' GROUP BY user_id`,
          [week ? 1 : 0, since],
        ),
      );
    case 'endgames':
      return toMap(
        await all(
          db,
          `SELECT user_id, CASE WHEN ?1 = 1 THEN sum(${solvedItem}) ELSE sum(times_correct) END AS value
           FROM (
             SELECT user_id, times_correct, last_drilled_at, last_drill_failed FROM blunders WHERE kind = 'endgame'
             UNION ALL
             SELECT user_id, times_correct, last_drilled_at, last_drill_failed FROM endgame_scenarios WHERE retired_at IS NULL
             UNION ALL
             SELECT user_id, times_correct, last_drilled_at, last_drill_failed FROM endgame_practice
           ) GROUP BY user_id`,
          [week ? 1 : 0, since],
        ),
      );
    case 'elo':
      return eloGainedByUser(db, since);
    case 'streak':
      return new Map(); // read straight off profiles
  }
}

// --- ranking -------------------------------------------------------------------

/**
 * Each player's knight rank (src/lib/ranks.ts: lifetime positions and days
 * trained, the same totals as profile.trainingTotals), batched. Decoration:
 * the caller catches a failure.
 */
export async function knightRanks(db: D1Database, userIds: readonly string[]): Promise<Map<string, { rank: number; renown: number }>> {
  const out = new Map<string, { rank: number; renown: number }>();
  for (const ids of chunk([...new Set(userIds)], 90)) {
    const rows = await all<{ user_id: string; positions: number | null; activeDays: number | null }>(
      db,
      `SELECT user_id,
              coalesce(sum(blunders_attempted), 0) AS positions,
              count(DISTINCT CASE WHEN blunders_correct > 0 THEN local_date END) AS activeDays
         FROM training_sessions
        WHERE user_id IN (${placeholders(ids.length)})
        GROUP BY user_id`,
      ids,
    );
    for (const r of rows) {
      const k = rankFor({ positions: r.positions ?? 0, activeDays: r.activeDays ?? 0 });
      out.set(r.user_id, { rank: k.number, renown: k.renown });
    }
  }
  return out;
}

export interface LeaderboardRowOut {
  rank: number;
  label: string;
  value: number;
  isMe: boolean;
  flair: string | null;
  supporter: SupporterBadge | null;
  /** Pixel avatar parts (src/lib/avatar.ts): the player's own, or the default generated from their id. */
  avatar: AvatarParts;
  /** Chess title read from Lichess or Chess.com (functions/_shared/chessTitle.ts); null when none. */
  title: string | null;
  /** Knight rank number (src/lib/ranks.ts); null when the lookup failed. */
  knightRank: number | null;
  /** Renown stars past the top rank (src/lib/ranks.ts); 0 below it. */
  renown: number;
  /** The gear their knight shows (worn item ids minus hidden slots, src/lib/equipment.ts), for the bust. */
  loadout: string[];
}

export interface RankedPlayer {
  rank: number;
  user_id: string;
  label: string;
  flair: string | null;
  /** Raw `profiles.avatar` JSON TEXT (resolved per row on the way out). */
  avatar: string | null;
  /** Missing in rankings cached before 2026-12-19. */
  title?: string | null;
  value: number;
}

/** Every ranked player for one metric × window. The same for every caller, so it is cached (rankingCache). */
export interface Ranking {
  since: string | null;
  computedAt: string;
  players: RankedPlayer[];
}

async function computeRanking(
  db: D1Database,
  metric: LeaderboardMetric,
  win: LeaderboardWindow,
  now: Date,
): Promise<Ranking> {
  const sinceDate = win === 'week' ? isoWeekStart(now) : null;
  const since = sinceDate ? sinceDate.toISOString() : '';
  const [profiles, values] = await Promise.all([
    all<{
      id: string;
      lichess_username: string | null;
      chesscom_username: string | null;
      flair: string | null;
      avatar: string | null;
      chess_title: string | null;
      current_streak_days: number;
      longest_streak_days: number;
    }>(
      db,
      `SELECT id, lichess_username, chesscom_username, flair, avatar, chess_title, current_streak_days, longest_streak_days
       FROM profiles WHERE leaderboard_opt_out = 0`,
    ),
    metricValues(db, metric, win, since),
  ]);
  // Two accounts on one chess handle (a player's second sign-in) both read
  // "eharris733": the same handle gets its generated number after it.
  const labels = profiles.map((p) => publicLabel(p));
  const seen = new Map<string, number>();
  for (const l of labels) seen.set(l, (seen.get(l) ?? 0) + 1);
  const scores = profiles.map((p, i) => ({
    user_id: p.id,
    label: (seen.get(labels[i]) ?? 0) > 1 ? `${labels[i]} #${generatedHandle(p.id).slice('Knight '.length)}` : labels[i],
    flair: p.flair || null,
    avatar: p.avatar,
    title: p.chess_title || null,
    value:
      metric === 'streak'
        ? Number(win === 'week' ? p.current_streak_days : p.longest_streak_days) || 0
        : values.get(p.id) ?? 0,
  }));
  return {
    since: sinceDate ? since : null,
    computedAt: now.toISOString(),
    players: rankByValue(scores).map(({ rank, item }) => ({ rank, ...item })),
  };
}

// --- ranking cache ---------------------------------------------------------------

/**
 * How long a computed ranking is served before it is recomputed. Each metric
 * scans every player's blunders or games (84k–145k rows, 40–420 ms of D1 time
 * on 2026-12-04, before migration 0020's covering index); computing it on every
 * tab click overloaded the database ("D1 DB is overloaded … within a 10 second
 * window") and the board failed.
 */
export const RANKING_TTL_MS = 3 * 60_000;
/** A ranking older than the TTL is still served while a recompute fails (D1 busy). */
export const RANKING_STALE_MS = 24 * 3600_000;

export interface RankingStore {
  read(key: string): Promise<Ranking | null>;
  write(key: string, ranking: Ranking): Promise<void>;
}

/** Isolate memory first, then the colo's Cache API (absent in tests and on *.pages.dev, where it is a no-op). */
export function rankingStore(origin: string | null): RankingStore {
  const memory = rankingMemory;
  const cache = origin && typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const url = (key: string) => new URL(`/__cache/leaderboard/v1/${encodeURIComponent(key)}`, origin!).toString();
  return {
    async read(key) {
      const hit = memory.get(key);
      if (hit) return hit;
      if (!cache) return null;
      try {
        const res = await cache.match(url(key));
        if (!res) return null;
        const ranking = (await res.json()) as Ranking;
        memory.set(key, ranking);
        return ranking;
      } catch {
        return null;
      }
    },
    async write(key, ranking) {
      memory.set(key, ranking);
      if (!cache) return;
      try {
        await cache.put(
          url(key),
          new Response(JSON.stringify(ranking), {
            headers: {
              'content-type': 'application/json',
              'cache-control': `max-age=${Math.floor(RANKING_STALE_MS / 1000)}`,
            },
          }),
        );
      } catch {
        // The memory copy still serves this isolate.
      }
    },
  };
}

/**
 * Plain data only: a Worker may share values between requests, never a
 * pending promise (one started by a request that is then cancelled can leave
 * every other awaiter hanging), so concurrent misses each recompute.
 */
const rankingMemory = new Map<string, Ranking>();

/**
 * The ranking for `key`: a fresh stored copy, else a recompute. A failed
 * recompute serves the stored copy while it is under RANKING_STALE_MS old;
 * only a failure with nothing stored throws.
 */
export async function cachedRanking(
  store: RankingStore,
  key: string,
  compute: () => Promise<Ranking>,
  now = new Date(),
): Promise<Ranking> {
  const stored = await store.read(key);
  const age = stored ? now.getTime() - Date.parse(stored.computedAt) : Infinity;
  if (stored && age < RANKING_TTL_MS) return stored;
  try {
    const fresh = await compute();
    await store.write(key, fresh);
    return fresh;
  } catch (e) {
    if (stored && age < RANKING_STALE_MS) {
      console.warn('[leaderboard] recompute failed, serving the stored ranking', key, e instanceof Error ? e.message : e);
      return stored;
    }
    throw e;
  }
}

// --- leaderboard.get -------------------------------------------------------------

async function leaderboard(
  db: D1Database,
  me: string,
  metric: LeaderboardMetric,
  win: LeaderboardWindow,
  limitN: number,
  now = new Date(),
  store: RankingStore | null = null,
) {
  const compute = () => computeRanking(db, metric, win, now);
  // The week window's key carries its Monday, so a new week never serves the last one.
  const key = `${metric}:${win}:${win === 'week' ? isoWeekStart(now).toISOString() : ''}`;
  const ranking = store ? await cachedRanking(store, key, compute, now) : await compute();
  const top = ranking.players.slice(0, limitN);
  const mine = ranking.players.find((p) => p.user_id === me) ?? null;
  // Supporter marks are decoration: a busy D1 leaves them off instead of failing the board.
  let badges = new Map<string, SupporterBadge | null>();
  try {
    badges = await supporterBadges(db, [...top.map((p) => p.user_id), ...(mine ? [me] : [])]);
  } catch (e) {
    console.warn('[leaderboard] supporter badges failed', e instanceof Error ? e.message : e);
  }
  let knights = new Map<string, { rank: number; renown: number }>();
  try {
    knights = await knightRanks(db, [...top.map((p) => p.user_id), ...(mine ? [me] : [])]);
  } catch (e) {
    console.warn('[leaderboard] knight ranks failed', e instanceof Error ? e.message : e);
  }
  // Busts show each knight's gear; a failed read leaves them bare.
  let looks = new Map<string, string[]>();
  try {
    looks = await shownLoadouts(db, [...top.map((p) => p.user_id), ...(mine ? [me] : [])]);
  } catch (e) {
    console.warn('[leaderboard] loadouts failed', e instanceof Error ? e.message : e);
  }
  const out = (p: RankedPlayer, isMe: boolean): LeaderboardRowOut => ({
    rank: p.rank,
    label: p.label,
    value: p.value,
    isMe,
    flair: p.flair,
    supporter: badges.get(p.user_id) ?? null,
    avatar: resolveAvatar(parseJson(p.avatar), p.user_id),
    title: p.title ?? null,
    knightRank: knights.get(p.user_id)?.rank ?? 1,
    renown: knights.get(p.user_id)?.renown ?? 0,
    loadout: looks.get(p.user_id) ?? [],
  });
  return {
    metric,
    window: win,
    since: ranking.since,
    rows: top.map((p) => out(p, p.user_id === me)),
    me: mine ? out(mine, true) : null,
  };
}

// --- leaderboard.public --------------------------------------------------------

export interface PublicLeaderboardPayload {
  since: string;
  computedAt: string;
  rows: {
    rank: number;
    label: string;
    platform: 'lichess' | 'chesscom' | null;
    rating: number | null;
    ratingCategory: string | null;
    value: number;
    flair: string | null;
    supporter: SupporterBadge | null;
    title: string | null;
  }[];
}

export async function computePublicLeaderboard(db: D1Database, now = new Date()): Promise<PublicLeaderboardPayload> {
  const since = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const solved = await all<{
    user_id: string;
    value: number;
    lichess_username: string | null;
    chesscom_username: string | null;
    flair: string | null;
    chess_title: string | null;
  }>(
    db,
    `SELECT s.user_id, s.value, p.lichess_username, p.chesscom_username, p.flair, p.chess_title
     FROM (SELECT user_id, sum(blunders_correct) AS value FROM training_sessions WHERE started_at >= ? GROUP BY user_id) s
     JOIN profiles p ON p.id = s.user_id
     WHERE p.leaderboard_opt_out = 0`,
    [since],
  );
  const top = rankByValue(solved.map((r) => ({ ...r, value: Number(r.value) || 0 }))).slice(0, 5);
  const badges = await supporterBadges(db, top.map((t) => t.item.user_id));
  const rows = await Promise.all(
    top.map(async ({ rank, item }) => {
      // Chess handles only — never the display name (it can be a real name).
      const platform: 'lichess' | 'chesscom' | null = item.lichess_username
        ? 'lichess'
        : item.chesscom_username
          ? 'chesscom'
          : null;
      let rating: { category: string; rating: number } | null = null;
      if (platform) {
        const games = await all<RecentGame>(
          db,
          // chess.com daily ("1/1209600") and correspondence have no rating category.
          `SELECT played_at, user_rating,
             CASE WHEN time_control LIKE '%/%' THEN NULL ELSE time_category END AS category
           FROM games
           WHERE user_id = ? AND platform = ? AND user_rating IS NOT NULL AND played_at IS NOT NULL
           ORDER BY played_at DESC LIMIT 50`,
          [item.user_id, platform === 'chesscom' ? 'chess.com' : 'lichess'],
        );
        rating = mainCategoryRating(games);
      }
      return {
        rank,
        label: item.lichess_username || item.chesscom_username || 'Player',
        platform,
        rating: rating?.rating ?? null,
        ratingCategory: rating?.category ?? null,
        value: item.value,
        flair: item.flair || null,
        supporter: badges.get(item.user_id) ?? null,
        title: item.chess_title || null,
      };
    }),
  );
  return { since, computedAt: now.toISOString(), rows };
}

// --- landing.stats -------------------------------------------------------------

export interface LandingStatsPayload {
  positionsReviewed: number;
  eloGained: number;
  computedAt: string;
}

export async function computeLandingStats(db: D1Database, now = new Date()): Promise<LandingStatsPayload> {
  const [reviewed, elo] = await Promise.all([
    first<{ n: number | null }>(db, `SELECT coalesce(sum(times_correct), 0) AS n FROM blunders`),
    eloGainedByUser(db, ''),
  ]);
  let eloGained = 0;
  for (const v of elo.values()) eloGained += v;
  return { positionsReviewed: Number(reviewed?.n ?? 0), eloGained, computedAt: now.toISOString() };
}

type CacheTable = 'landing_stats_cache' | 'public_leaderboard_cache' | 'achievement_rarity_cache';

/**
 * Landing stats read as running totals, so they must never go down. The raw
 * aggregates can: `sum(times_correct)` loses rows whenever a game is
 * re-analyzed, games are bulk-deleted or an account is deleted, and the Elo
 * rule drops when a player's latest rating falls. Each recompute keeps the
 * higher of the fresh value and the cached one (a high-water mark).
 */
export function monotonicLandingStats(
  prev: Partial<LandingStatsPayload> | null,
  fresh: LandingStatsPayload,
): LandingStatsPayload {
  const keep = (a: unknown, b: number) => (typeof a === 'number' && Number.isFinite(a) && a > b ? a : b);
  return {
    positionsReviewed: keep(prev?.positionsReviewed, fresh.positionsReviewed),
    eloGained: keep(prev?.eloGained, fresh.eloGained),
    computedAt: fresh.computedAt,
  };
}

export interface CachedOptions<T> {
  /** Combine the previous cached payload (null when none or corrupt) with a fresh one before storing it. */
  merge?: (prev: T | null, fresh: T) => T;
}

/**
 * Serve the singleton cache row while fresh; otherwise recompute and upsert
 * it. A failed recompute (the aggregates scan every row and can hit D1's
 * limits) or a failed cache read/write never turns into a 500 while a cached
 * payload exists: the last cached payload is served instead. Only a failure
 * with nothing cached at all is thrown.
 */
export async function cached<T>(
  db: D1Database,
  table: CacheTable,
  ttlMs: number,
  compute: () => Promise<T>,
  now = new Date(),
  opts: CachedOptions<T> = {},
): Promise<T> {
  let prev: T | null = null;
  let isFresh = false;
  try {
    const row = await first<{ payload: string; computed_at: string }>(
      db,
      `SELECT payload, computed_at FROM ${table} WHERE id = 1`,
    );
    if (row) {
      try {
        prev = JSON.parse(row.payload) as T;
        isFresh = Date.parse(row.computed_at) > now.getTime() - ttlMs;
      } catch {
        // corrupt row: recompute
      }
    }
  } catch (e) {
    console.error(`[rpc] ${table} read failed`, e instanceof Error ? e.message : e);
  }
  if (prev !== null && isFresh) return prev;

  let next: T;
  try {
    const computed = await compute();
    next = opts.merge ? opts.merge(prev, computed) : computed;
  } catch (e) {
    if (prev === null) throw e;
    console.error(`[rpc] ${table} recompute failed, serving the stale row`, e instanceof Error ? e.message : e);
    return prev;
  }
  try {
    await run(
      db,
      `INSERT INTO ${table} (id, payload, computed_at) VALUES (1, ?, ?)
       ON CONFLICT (id) DO UPDATE SET payload = excluded.payload, computed_at = excluded.computed_at`,
      [JSON.stringify(next), nowIso()],
    );
  } catch (e) {
    console.error(`[rpc] ${table} write failed`, e instanceof Error ? e.message : e);
  }
  return next;
}

// --- registry ------------------------------------------------------------------

export const handlers: RpcRegistry = {
  'leaderboard.get': userRpc<{ metric?: unknown; window?: unknown; limit?: unknown }>(async (ctx, args) => {
    const metric = args.metric as LeaderboardMetric;
    const win = (args.window ?? 'all') as LeaderboardWindow;
    if (!METRICS.includes(metric)) throw badRequest(`unknown metric ${String(args.metric)}`);
    if (!WINDOWS.includes(win)) throw badRequest(`unknown window ${String(args.window)}`);
    const n = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.floor(args.limit) : 20;
    const origin = ctx.request ? new URL(ctx.request.url).origin : null;
    return leaderboard(ctx.db, ctx.user.id, metric, win, Math.min(Math.max(n, 1), 100), new Date(), rankingStore(origin));
  }),

  'leaderboard.public': publicRpc(async (ctx) =>
    cached(ctx.db, 'public_leaderboard_cache', PUBLIC_LEADERBOARD_TTL_MS, () => computePublicLeaderboard(ctx.db)),
  ),

  'landing.stats': publicRpc(async (ctx) =>
    cached(ctx.db, 'landing_stats_cache', LANDING_STATS_TTL_MS, () => computeLandingStats(ctx.db), new Date(), {
      merge: monotonicLandingStats,
    }),
  ),
};

export const __test = { leaderboard, rankingMemory };
