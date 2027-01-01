import { batch, first, scalar, stmt } from './db';

/**
 * Guest → account merge (2026-12-03, feat/guest-training).
 *
 * A landing visitor who types a username becomes a better-auth anonymous user
 * (plugin `anonymous`, see ./auth.ts) and trains their first positions on it.
 * When they sign in with Google, Lichess, Apple or the test-mode email, the
 * plugin's `onLinkAccount` hands us both ids before it deletes the guest user;
 * this moves every row the guest owns onto the real account in one D1 batch.
 *
 * Collisions (a returning player who already has the same game / position /
 * achievement) hit the table's unique key, so `UPDATE OR IGNORE` leaves that
 * row on the guest, and the same batch deletes what's left. Blunders of a game
 * that stayed behind go with it (blunders.game_id → games.id cascades).
 * So a returning player keeps their own copy and gains only what is new.
 *
 * Every table with a `user_id` column must be listed here or in
 * NOT_MERGED_TABLES — guestMerge.test.ts introspects the schema and fails
 * otherwise, so a new table can't be forgotten.
 */

/** Order matters: parents before the rows that reference them. */
export const USER_OWNED_TABLES = [
  'games',
  'blunders',
  // Brilliant / Great moves (0025): found by a guest's sync analysis too.
  'brilliancies',
  'endgame_scenarios',
  // Practice endgames (0028), keyed by position id.
  'endgame_practice',
  // Endgame lessons finished (0030).
  'endgame_lessons_done',
  'opening_deviations',
  'repertoire_moves',
  'training_sessions',
  'game_annotations',
  'user_achievements',
  'course_progress',
  'course_focus',
  // The place inside a half-done lesson (0029).
  'course_place',
  'bot_progress',
  'bot_games',
  'game_reviews',
  // The Lord of the Board story pathway (0019): a guest may start it on the free bots.
  'story_state',
  // Gold (0034): a guest's coins come along. A one-off both accounts were paid
  // (a rank purse, back-pay) hits UNIQUE(user_id, reason, ref) and is dropped.
  'gold_ledger',
  // The knight's journey (0035): squares, gear and the knight's place come along.
  // A square both accounts claimed collides on its key and the guest's copy is dropped.
  'journey_squares',
  'journey_state',
  'armory_items',
  // Cosmetics bought with gold (0040) come along with the gold that paid for them.
  'owned_cosmetics',
] as const;

/**
 * Tables with a `user_id` a guest never writes (billing, email, referral
 * grants) — left to cascade with the guest user.
 */
export const NOT_MERGED_TABLES = [
  'supporters',
  'apple_subscriptions',
  'supporter_grants',
  'email_confirmations',
  'email_sends',
  'email_clicks',
  'email_notes',
  'supporter_thanks',
  // Baron offers (0036): paid only from a real account.
  'lifetime_barons',
  'founder_seats',
] as const;

/**
 * Profile fields a guest sets while training. Copied onto a brand-new account
 * wholesale (its profile is the untouched default), and onto a returning
 * account only where its value is empty.
 */
const PROFILE_FIELDS_FRESH = [
  'lichess_username',
  'chesscom_username',
  'preferred_rated_only',
  'preferred_time_controls',
  'show_answer_on_miss',
  'autoplay_refutation',
  'reveal_before_solve',
  'current_streak_days',
  'longest_streak_days',
  'last_drill_local_date',
  'timezone',
  'anon_id',
  'last_synced_lichess_at',
  'last_synced_chesscom_at',
  // The onboarding questions (2026-12-16): time controls above, plus the
  // plan level and the target/focus answers.
  'commitment_level',
  'daily_positions_goal',
  'daily_games_goal',
  'daily_plan',
  'onboarding_answers',
  // The knight a guest made before the wall (2026-12-31 audit test).
  'avatar',
] as const;
const PROFILE_FIELDS_IF_EMPTY = ['lichess_username', 'chesscom_username', 'anon_id', 'timezone', 'onboarding_answers', 'avatar'] as const;

export interface GuestMergeResult {
  /** The target already had games before the merge (a returning player). */
  returning: boolean;
  /** Rows moved per table (only tables with changes). */
  moved: Record<string, number>;
}

/** Move everything `guestId` owns onto `userId`. Safe to run twice (the second run moves nothing). */
export async function mergeGuestInto(db: D1Database, guestId: string, userId: string): Promise<GuestMergeResult> {
  if (!guestId || !userId || guestId === userId) return { returning: false, moved: {} };

  const returning = ((await scalar<number>(db, 'SELECT count(*) FROM games WHERE user_id = ?', [userId])) ?? 0) > 0;
  const guestProfile = await first<Record<string, unknown>>(db, 'SELECT * FROM profiles WHERE id = ?', [guestId]);

  const statements: D1PreparedStatement[] = [];
  if (guestProfile) {
    const fields = returning ? PROFILE_FIELDS_IF_EMPTY : PROFILE_FIELDS_FRESH;
    const sets = fields.map((f) =>
      returning || (PROFILE_FIELDS_IF_EMPTY as readonly string[]).includes(f)
        ? `${f} = COALESCE(NULLIF(${f}, ''), (SELECT ${f} FROM profiles WHERE id = ?1))`
        : `${f} = (SELECT ${f} FROM profiles WHERE id = ?1)`,
    );
    statements.push(stmt(db, `UPDATE profiles SET ${sets.join(', ')} WHERE id = ?2`, [guestId, userId]));
  }
  for (const table of USER_OWNED_TABLES) {
    statements.push(stmt(db, `UPDATE OR IGNORE ${table} SET user_id = ? WHERE user_id = ?`, [userId, guestId]));
  }
  // What stayed behind collided with the account's own rows. Delete it here
  // rather than leaning on the FKs: games.user_id and blunders.user_id are
  // ON DELETE SET NULL (a Supabase-era rule), so the guest's deletion would
  // leave ownerless rows.
  for (const table of [...USER_OWNED_TABLES].reverse()) {
    statements.push(stmt(db, `DELETE FROM ${table} WHERE user_id = ?`, [guestId]));
  }
  const results = await batch(db, statements);

  const moved: Record<string, number> = {};
  const offset = guestProfile ? 1 : 0;
  USER_OWNED_TABLES.forEach((table, i) => {
    const n = results[i + offset]?.meta?.changes ?? 0;
    if (n > 0) moved[table] = n;
  });
  return { returning, moved };
}

/** Guests older than this are deleted by the notifier's hourly cleanup. */
export const GUEST_MAX_AGE_DAYS = 7;
