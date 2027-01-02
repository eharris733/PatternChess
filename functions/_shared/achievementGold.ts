/**
 * Achievements pay gold (2026-12-30). Achievements are evaluated in the
 * browser (src/lib/achievements.ts), so the server never pays on the client's
 * word for a metric it can count itself:
 *
 * - `SERVER_VERIFIED_METRICS`: computed here from the player's own D1 rows
 *   (blunders, games, scenarios, sessions, course progress, referrals,
 *   opening deviations), with the same rules the client uses. The streak is
 *   the stored longest streak capped by the longest run of UTC days the server
 *   has training sessions for (gaps of up to two days bridged, like freezes).
 * - Everything else (follows, shares, the training-filter flag, opening
 *   reviews opened, rating gained) pays only once the client has recorded it
 *   in `user_achievements`, and at most UNVERIFIED_ACHIEVEMENT_GOLD.
 *
 * Each achievement pays once: a `gold_ledger` row with reason 'achievement'
 * and ref = its id (unique per player), unmultiplied like rank purses.
 * Since 2027-01-01 nothing pays on its own: an earned achievement waits as
 * "ready to collect" (`achievementCollectState`) until the player presses
 * Collect (`achievements.collect` → `payAchievements` with its ids).
 */
import { all, first, scalar } from './db';
import { awardGold } from './gold';
import { trainingTotalsFor } from './rpc/profile';
import {
  ACHIEVEMENTS,
  EMPTY_METRICS,
  SERVER_VERIFIED_METRICS,
  achievementGold,
  type AchievementMetrics,
} from '../../src/lib/achievements';

/** BOOK_DEPTH_PLY in src/chess/openingDeviation.ts (move 10); achievementGold.test.ts keeps them equal. */
export const BOOK_DEPTH_PLY_SQL = 20;
/** Missed days a streak can bridge (the streak-freeze cap). */
const STREAK_GAP_DAYS = 2;
const DAY_MS = 86_400_000;

/** The longest run of training days the server has sessions for, bridging up to two missed days. */
export function longestSessionRun(days: readonly string[]): number {
  const sorted = [...new Set(days)].sort();
  let best = 0;
  let start = 0;
  let prev = 0;
  for (const d of sorted) {
    const t = Date.parse(`${d}T00:00:00Z`);
    if (!Number.isFinite(t)) continue;
    if (best === 0 || (t - prev) / DAY_MS > STREAK_GAP_DAYS + 1) start = t;
    prev = t;
    best = Math.max(best, Math.round((t - start) / DAY_MS) + 1);
  }
  return best;
}

/** The verifiable metrics, counted from the player's own rows. Unverifiable ones stay 0. */
export async function serverAchievementMetrics(db: D1Database, userId: string): Promise<AchievementMetrics> {
  const [blunders, profile, scenarios, games, book, lessons, sessionDays, totals] = await Promise.all([
    first<Record<string, number>>(
      db,
      `SELECT
         coalesce(sum(times_correct), 0) AS reviewed,
         count(*) AS total,
         coalesce(sum(CASE WHEN cycle_number >= 4 AND times_attempted > 0 AND times_correct * 1.0 / times_attempted >= 0.8 THEN 1 ELSE 0 END), 0) AS mastered,
         coalesce(sum(CASE WHEN kind = 'opening' THEN times_correct ELSE 0 END), 0) AS opening_solved,
         coalesce(sum(CASE WHEN kind = 'opening' AND cycle_number >= 4 AND times_attempted > 0 AND times_correct * 1.0 / times_attempted >= 0.8 THEN 1 ELSE 0 END), 0) AS opening_mastered,
         coalesce(sum(CASE WHEN kind = 'endgame' THEN times_correct ELSE 0 END), 0) AS endgame_solved,
         coalesce(sum(CASE WHEN kind = 'endgame' AND cycle_number >= 4 AND times_attempted > 0 AND times_correct * 1.0 / times_attempted >= 0.8 THEN 1 ELSE 0 END), 0) AS endgame_mastered
       FROM blunders WHERE user_id = ?`,
      [userId],
    ),
    first<{ longest: number | null; lichess: string | null; chesscom: string | null; referrals: number | null; chapters: number | null }>(
      db,
      `SELECT longest_streak_days AS longest, lichess_username AS lichess, chesscom_username AS chesscom,
              referrals_count AS referrals,
              CASE WHEN json_valid(learn_chapters_done) THEN json_array_length(learn_chapters_done) ELSE 0 END AS chapters
         FROM profiles WHERE id = ?`,
      [userId],
    ),
    first<Record<string, number>>(
      db,
      `SELECT
         coalesce(sum(CASE WHEN status = 'passed' THEN 1 ELSE 0 END), 0) AS rescued,
         coalesce(sum(attempts), 0) AS playouts,
         coalesce(sum(times_correct), 0) AS solved,
         coalesce(sum(CASE WHEN cycle_number >= 4 THEN 1 ELSE 0 END), 0) AS mastered
       FROM endgame_scenarios WHERE user_id = ? AND retired_at IS NULL`,
      [userId],
    ),
    scalar<number>(db, 'SELECT count(*) FROM games WHERE user_id = ?', [userId]),
    scalar<number>(
      db,
      `SELECT count(*) FROM opening_deviations
        WHERE user_id = ?1 AND (
          status = 'in_book'
          OR (status = 'user_left' AND (CASE WHEN reason = 'past_book' THEN book_end_ply ELSE ply END) >= ?2)
          OR (status IN ('theory_end', 'opponent_left') AND (book_end_ply IS NULL OR book_end_ply >= ?2)))`,
      [userId, BOOK_DEPTH_PLY_SQL],
    ),
    scalar<number>(db, 'SELECT count(*) FROM course_progress WHERE user_id = ?', [userId]),
    all<{ d: string }>(
      db,
      'SELECT DISTINCT substr(started_at, 1, 10) AS d FROM training_sessions WHERE user_id = ? AND blunders_attempted > 0',
      [userId],
    ),
    trainingTotalsFor(db, userId),
  ]);
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const run = longestSessionRun(sessionDays.map((r) => r.d));
  return {
    ...EMPTY_METRICS,
    reviewed: n(blunders?.reviewed),
    mastered: n(blunders?.mastered),
    totalBlunders: n(blunders?.total),
    gamesAnalyzed: n(games),
    longestStreakDays: Math.min(n(profile?.longest), run),
    connectedLichess: profile?.lichess ? 1 : 0,
    connectedChesscom: profile?.chesscom ? 1 : 0,
    endgamesRescued: n(scenarios?.rescued),
    referralsCount: n(profile?.referrals),
    minutesTrained: totals.minutes,
    activeDays: totals.activeDays,
    openingSolved: n(blunders?.opening_solved),
    openingMastered: n(blunders?.opening_mastered),
    bookDepthGames: n(book),
    lessonsFinished: n(lessons) + n(profile?.chapters),
    endgamePlayouts: n(scenarios?.playouts),
    endgameSolved: n(scenarios?.solved) + n(blunders?.endgame_solved),
    endgameMastered: n(scenarios?.mastered) + n(blunders?.endgame_mastered),
  };
}

/**
 * The achievements the player holds that the server will pay for: every
 * verifiable one its own count reaches, plus every unverifiable one the client
 * has recorded.
 */
export async function payableAchievements(db: D1Database, userId: string): Promise<string[]> {
  const [metrics, recorded] = await Promise.all([
    serverAchievementMetrics(db, userId),
    all<{ achievement_id: string }>(db, 'SELECT achievement_id FROM user_achievements WHERE user_id = ?', [userId]),
  ]);
  const claimed = new Set(recorded.map((r) => r.achievement_id));
  return ACHIEVEMENTS.filter((a) =>
    SERVER_VERIFIED_METRICS.has(a.metric) ? metrics[a.metric] >= a.threshold : claimed.has(a.id),
  ).map((a) => a.id);
}

export interface AchievementPaid {
  id: string;
  amount: number;
}

export interface AchievementCollectState {
  /** Earned (as the server counts it) and not paid yet: waiting for the player's Collect, biggest purse first. */
  ready: AchievementPaid[];
  /** Already paid (collected, or paid automatically before collecting existed), newest first. */
  collected: Array<AchievementPaid & { at: string }>;
}

/**
 * What the player can collect (2027-01-01, B1): every payable achievement
 * with gold and no 'achievement' ledger row yet. Anything paid before the
 * Collect step (the automatic payout of 2026-12-30) already has its row, so it
 * counts as collected and never pays twice.
 */
export async function achievementCollectState(db: D1Database, userId: string): Promise<AchievementCollectState> {
  const [ids, done] = await Promise.all([
    payableAchievements(db, userId),
    all<{ ref: string; amount: number; created_at: string }>(
      db,
      "SELECT ref, amount, created_at FROM gold_ledger WHERE user_id = ? AND reason = 'achievement' ORDER BY created_at DESC",
      [userId],
    ),
  ]);
  const paidBefore = new Set(done.map((r) => r.ref));
  const ready = ids
    .filter((id) => !paidBefore.has(id))
    .map((id) => ({ id, amount: achievementGold(id) }))
    .filter((p) => p.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  return { ready, collected: done.map((r) => ({ id: r.ref, amount: Number(r.amount) || 0, at: r.created_at })) };
}

/**
 * Pays the named achievements the player holds and hasn't been paid for
 * (once each: the ledger's unique (user, 'achievement', id) row, so a double
 * click or two tabs never pay twice). Ids the server doesn't count as earned
 * are skipped. `ids` omitted = everything payable. Returns what this call paid.
 */
export async function payAchievements(db: D1Database, userId: string, only?: readonly string[]): Promise<AchievementPaid[]> {
  const [ids, done] = await Promise.all([
    payableAchievements(db, userId),
    all<{ ref: string }>(db, "SELECT ref FROM gold_ledger WHERE user_id = ? AND reason = 'achievement'", [userId]),
  ]);
  const wanted = only ? new Set(only) : null;
  const paidBefore = new Set(done.map((r) => r.ref));
  const out: AchievementPaid[] = [];
  for (const id of ids) {
    if (paidBefore.has(id) || (wanted && !wanted.has(id))) continue;
    const base = achievementGold(id);
    if (base <= 0) continue;
    const paid = await awardGold(db, userId, { reason: 'achievement', ref: id, base, multiply: false });
    if (paid.amount > 0) out.push({ id, amount: paid.amount });
  }
  return out;
}
