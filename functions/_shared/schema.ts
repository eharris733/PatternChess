// Decode map for the D1 app database (d1/migrations/0001_app.sql + 0002_auth.sql).
//
// D1 stores booleans as INTEGER 0/1, jsonb/text[] as JSON TEXT and timestamps
// as ISO TEXT. API responses must keep the row shape PostgREST returned
// (snake_case, real booleans, parsed JSON/arrays) so the client's mappers keep
// working: run every row read from an app table through decodeRow(), and every
// object written to one through encodeRow().
//
// Timestamps: one canonical format, ISO 8601 UTC with milliseconds
// (`2026-11-22T03:16:41.851Z`, what Date#toISOString() prints), so string
// comparison in SQL equals time order. encodeRow() normalizes ts columns to it.
//
// This file is also imported by scripts/migrate/import-d1.mjs (Node strips the
// types), so keep it free of non-erasable TypeScript (no enums/namespaces) and
// of runtime imports.

export interface TableSpec {
  /** INTEGER 0/1 columns that the API returns as booleans. */
  readonly bool: readonly string[];
  /** TEXT columns holding JSON (jsonb and text[] in Postgres). */
  readonly json: readonly string[];
  /** TEXT timestamp columns (timestamptz in Postgres), canonical ISO UTC. */
  readonly ts: readonly string[];
}

const spec = (s: Partial<TableSpec>): TableSpec => ({
  bool: s.bool ?? [],
  json: s.json ?? [],
  ts: s.ts ?? [],
});

export const TABLES: Record<string, TableSpec> = {
  profiles: spec({
    bool: [
      'preferred_rated_only',
      'show_engine_evals',
      'reveal_before_solve',
      'autoplay_refutation',
      'used_training_filter',
      'sounds_enabled',
      'leaderboard_opt_out',
      'followed_instagram',
      'followed_tiktok',
      'followed_youtube',
      'joined_discord',
      'show_answer_on_miss',
      'email_opt_in',
    ],
    json: ['preferred_time_controls', 'learn_chapters_done', 'avatar', 'path_rewards_claimed', 'onboarding_answers', 'opening_focus', 'daily_plan'],
    ts: [
      'created_at',
      'last_synced_lichess_at',
      'last_synced_chesscom_at',
      'contact_email_verified_at',
      'email_prompted_at',
      'course_prompted_at',
      'supporter_prompted_at',
      'email_unsubscribed_at',
      'chess_title_checked_at',
      'cosmetics_grandfathered_at',
    ],
  }),
  endgame_practice: spec({
    bool: ['last_drill_failed'],
    ts: ['last_played_at', 'last_drilled_at', 'next_drill_at', 'created_at'],
  }),
  games: spec({
    bool: ['rated'],
    json: ['clock_per_ply'],
    ts: ['played_at', 'created_at', 'analyzed_at', 'parsed_metadata_at', 'opening_classified_at', 'brilliancy_scanned_at'],
  }),
  blunders: spec({
    bool: ['last_drill_failed'],
    json: ['correct_moves', 'solution_line', 'motifs', 'drill_data'],
    ts: ['last_drilled_at', 'next_drill_at', 'created_at', 'deepened_at', 'retired_at'],
  }),
  endgame_scenarios: spec({
    bool: ['last_drill_failed'],
    ts: ['last_played_at', 'created_at', 'verified_at', 'retired_at', 'last_drilled_at', 'next_drill_at'],
  }),
  opening_deviations: spec({
    json: ['theory_moves'],
    ts: ['evaluated_at', 'created_at', 'past_book_checked_at'],
  }),
  repertoire_moves: spec({ ts: ['created_at'] }),
  training_sessions: spec({ ts: ['started_at', 'ended_at'] }),
  game_annotations: spec({ json: ['annotations'], ts: ['created_at', 'updated_at'] }),
  supporters: spec({
    bool: ['cancel_at_period_end'],
    ts: ['current_period_end', 'first_supported_at', 'beta_invited_at', 'created_at', 'updated_at'],
  }),
  funnel_events: spec({ ts: ['created_at'] }),
  // Rebuilt in 0013_email_v2.sql: + variant, meta (JSON), dedupe_key, holdout, status.
  email_sends: spec({ bool: ['holdout'], json: ['meta'], ts: ['sent_at'] }),
  email_confirmations: spec({ ts: ['created_at'] }),
  event_digest_subscribers: spec({
    ts: ['created_at', 'confirmed_at', 'unsubscribed_at', 'last_sent_at'],
  }),
  lead_outreach: spec({ ts: ['contacted_at'] }),
  // D1-native (0017): win-back leads that can't be messaged.
  lead_unreachable: spec({ ts: ['marked_at'] }),
  landing_stats_cache: spec({ json: ['payload'], ts: ['computed_at'] }),
  public_leaderboard_cache: spec({ json: ['payload'], ts: ['computed_at'] }),
  benchmarks: spec({}),
  // D1-native (0003, 0008): the daily Instagram/TikTok puzzle queue (scripts/social/).
  social_posts: spec({ json: ['puzzle', 'script'], ts: ['insights_at', 'posted_at', 'created_at'] }),
  // D1-native (0042): the #daily-puzzle queue (scripts/discord/, workers/notifier/src/discordPuzzle.ts).
  discord_puzzles: spec({ ts: ['posted_at', 'created_at'] }),
  // D1-native (0043): YouTube videos announced in #new-videos (workers/notifier/src/discordVideos.ts).
  discord_videos: spec({ ts: ['created_at'] }),
  // D1-native (0045): what the Worker posted in #ranks-and-leaderboards (discordBoards.ts).
  discord_state: spec({ ts: ['updated_at'] }),
  // D1-native (0044): connected Discord accounts (workers/notifier/src/discordLink.ts).
  discord_links: spec({ bool: ['in_server', 'announce'], json: ['roles'], ts: ['synced_at', 'created_at'] }),
  // D1-native (0005): Supporter perks granted without Stripe (the referral reward).
  supporter_grants: spec({ ts: ['starts_at', 'ends_at', 'created_at'] }),
  // D1-native (0010_apple_iap.sql): App Store subscriptions from the iOS app.
  apple_subscriptions: spec({ ts: ['expires_at', 'revoked_at', 'created_at', 'updated_at'] }),
  // D1-native (0006_courses.sql): finished course days and the followed course.
  course_progress: spec({ ts: ['completed_at'] }),
  course_focus: spec({ ts: ['updated_at'] }),
  // D1-native (0029_course_place.sql): the place inside the current lesson.
  course_place: spec({ ts: ['updated_at'] }),
  // D1-native (0030_lesson_video_learned.sql): endgame lessons finished.
  endgame_lessons_done: spec({ ts: ['done_at'] }),
  // D1-native (0007_feedback_round.sql): achievement unlocks + rarity cache,
  // alerting state and per-hour RPC failure counts.
  user_achievements: spec({ ts: ['earned_at'] }),
  achievement_rarity_cache: spec({ json: ['payload'], ts: ['computed_at'] }),
  alert_state: spec({ ts: ['failing_since', 'last_alert_at', 'updated_at'] }),
  rpc_errors: spec({}),
  // D1-native (0034_gold.sql): every coin earned or spent (src/lib/gold.ts).
  gold_ledger: spec({ json: ['parts'], ts: ['created_at'] }),
  // D1-native (0035): the knight's journey and its armory.
  journey_squares: spec({ ts: ['claimed_at'] }),
  // D1-native (0036): Lifetime Barons and the first 100 Barons' founder seats.
  lifetime_barons: spec({ bool: ['livemode'], ts: ['reserved_until', 'created_at', 'paid_at', 'revoked_at'] }),
  founder_seats: spec({ bool: ['livemode'], ts: ['claimed_at', 'call_done_at', 'diagnosis_sent_at'] }),
  journey_state: spec({ json: ['positions', 'hidden_slots'], ts: ['intro_at', 'updated_at'] }),
  armory_items: spec({ bool: ['equipped'], ts: ['acquired_at'] }),
  // D1-native (0040): cosmetics bought with gold, or kept from the old unlocks.
  owned_cosmetics: spec({ ts: ['acquired_at'] }),
  // D1-native (0011_bots_reviews.sql): the bot ladder and question-led reviews.
  bot_progress: spec({ ts: ['beaten_at', 'updated_at'] }),
  bot_games: spec({ ts: ['created_at'] }),
  // D1-native (0025): Brilliant / Great moves from the player's games (Vault Brilliant tab).
  brilliancies: spec({ ts: ['created_at'] }),
  game_reviews: spec({ json: ['answers'], ts: ['completed_at'] }),
  // D1-native (0019_story_pathway.sql): the story pathway's self-rating and deal.
  story_state: spec({ ts: ['deal_accepted_at', 'updated_at'] }),
  // D1-native (0013_email_v2.sql): tracked email link clicks and the weekly
  // report's personal note (workers/notifier).
  email_clicks: spec({ ts: ['clicked_at'] }),
  email_notes: spec({ ts: ['created_at'] }),
  // D1-native (0022_supporter_thanks.sql): who was sent the Supporter thank-you (workers/notifier).
  supporter_thanks: spec({ ts: ['sent_at'] }),
  // better-auth tables (camelCase columns; better-auth's own adapter handles
  // them, these entries exist for admin queries and the importer).
  user: spec({ bool: ['emailVerified', 'isAnonymous'], ts: ['createdAt', 'updatedAt'] }),
  session: spec({ ts: ['expiresAt', 'createdAt', 'updatedAt'] }),
  account: spec({
    ts: ['accessTokenExpiresAt', 'refreshTokenExpiresAt', 'createdAt', 'updatedAt'],
  }),
  verification: spec({ ts: ['expiresAt', 'createdAt', 'updatedAt'] }),
};

/** The 17 app tables ported from Supabase `public` (excludes better-auth's and the D1-native ones). */
export const APP_TABLES: readonly string[] = Object.keys(TABLES).filter(
  (t) =>
    ![
      'user',
      'session',
      'account',
      'verification',
      'social_posts',
      'discord_puzzles',
      'discord_videos',
      'discord_links',
      'discord_state',
      'supporter_grants',
      'course_progress',
      'course_focus',
      'course_place',
      'endgame_lessons_done',
      'user_achievements',
      'achievement_rarity_cache',
      'alert_state',
      'rpc_errors',
      'gold_ledger',
      'journey_squares',
      'lifetime_barons',
      'founder_seats',
      'journey_state',
      'armory_items',
      'owned_cosmetics',
      'apple_subscriptions',
      'bot_progress',
      'bot_games',
      'game_reviews',
      'story_state',
      'lead_unreachable',
      'email_clicks',
      'email_notes',
      'supporter_thanks',
      'brilliancies',
    ].includes(t),
);

function tableSpec(table: string): TableSpec {
  const s = TABLES[table];
  if (!s) throw new Error(`schema: unknown table "${table}"`);
  return s;
}

/**
 * D1 row -> PostgREST-shaped row: INTEGER 0/1 -> boolean, JSON TEXT -> parsed.
 * Only keys present on the row are touched, so partial selects work. NULL stays
 * null. Columns not in the map (and computed aliases) pass through unchanged.
 */
export function decodeRow<T = Record<string, unknown>>(
  table: string,
  row: Record<string, unknown>,
): T {
  const s = tableSpec(table);
  const out: Record<string, unknown> = { ...row };
  for (const col of s.bool) {
    const v = out[col];
    if (typeof v === 'number') out[col] = v !== 0;
    else if (typeof v === 'bigint') out[col] = v !== 0n;
  }
  for (const col of s.json) {
    const v = out[col];
    if (typeof v === 'string') {
      try {
        out[col] = JSON.parse(v);
      } catch {
        // Leave malformed text as-is rather than failing the whole response.
      }
    }
  }
  return out as T;
}

export function decodeRows<T = Record<string, unknown>>(
  table: string,
  rows: readonly Record<string, unknown>[],
): T[] {
  return rows.map((r) => decodeRow<T>(table, r));
}

/**
 * Object -> D1-bindable row (inverse of decodeRow), for inserts and updates:
 * boolean -> 0/1, JSON columns -> JSON.stringify (always, even for strings,
 * so pass the decoded value), timestamp columns -> canonical ISO UTC
 * (accepts Date, epoch ms, or any parseable string such as PostgREST's
 * `…034104+00:00`). `undefined` keys are dropped so the result can drive an
 * INSERT column list. For `games`, writing `time_control` also fills
 * `time_category` unless the caller set it explicitly.
 */
export function encodeRow(
  table: string,
  obj: Record<string, unknown>,
): Record<string, string | number | null> {
  const s = tableSpec(table);
  const bool = new Set(s.bool);
  const json = new Set(s.json);
  const ts = new Set(s.ts);
  const out: Record<string, string | number | null> = {};
  for (const [col, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v === null) {
      out[col] = null;
    } else if (json.has(col)) {
      out[col] = JSON.stringify(v);
    } else if (bool.has(col)) {
      out[col] = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    } else if (ts.has(col)) {
      out[col] = toIsoTimestamp(v as string | number | Date);
    } else if (typeof v === 'boolean') {
      out[col] = v ? 1 : 0;
    } else if (typeof v === 'string' || typeof v === 'number') {
      out[col] = v;
    } else if (typeof v === 'bigint') {
      out[col] = Number(v);
    } else {
      throw new TypeError(`schema: ${table}.${col} is not a JSON column; got ${typeof v}`);
    }
  }
  if (table === 'games' && 'time_control' in out && !('time_category' in obj)) {
    out.time_category = timeCategory(out.time_control as string | null);
  }
  return out;
}

const TS_RE =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*(Z|z|[+-]\d{2}(?::?\d{2})?)?$/;

/**
 * Canonical timestamp: ISO 8601 UTC with exactly 3 fractional digits.
 * Postgres microseconds are truncated to milliseconds. A string without an
 * offset is read as UTC. Unparseable strings are returned unchanged (and
 * other values throw), so bad input surfaces instead of turning into NULL.
 */
export function toIsoTimestamp(v: string | number | Date): string {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) throw new RangeError('schema: invalid Date');
    return v.toISOString();
  }
  if (typeof v === 'number') return new Date(v).toISOString();
  if (typeof v !== 'string') throw new TypeError(`schema: not a timestamp: ${typeof v}`);
  const m = TS_RE.exec(v.trim());
  if (!m) return v;
  const [, date, hm, sec = '00', frac = '', rawOff] = m;
  const ms = (frac + '000').slice(0, 3);
  let off = rawOff === undefined || rawOff === 'z' ? 'Z' : rawOff;
  if (off !== 'Z') {
    const sign = off[0];
    const digits = off.slice(1).replace(':', '');
    off = `${sign}${digits.slice(0, 2)}:${(digits.slice(2) || '00').padEnd(2, '0')}`;
  }
  const d = new Date(`${date}T${hm}:${sec}.${ms}${off}`);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}

export type TimeCategory = 'bullet' | 'blitz' | 'rapid' | 'classical';

/**
 * games.time_category from a raw time-control header. Exact parity with the
 * Postgres aggregates (landing_stats, leaderboard, public_leaderboard,
 * email_report_data) and the client's categoryForTimeControl()
 * (src/services/chessApiService.ts): base = leading digits of the last '/'
 * segment of the part before '+' ("300+5" -> 300, "1/86400" -> 86400), then
 * < 180 bullet, < 600 blitz, < 1800 rapid, else classical. NULL when there
 * are no leading digits ("-", NULL).
 *
 * Known quirk kept for parity: "1 day per move" parses as 1 -> bullet.
 */
export function timeCategory(timeControl: string | null | undefined): TimeCategory | null {
  if (!timeControl) return null;
  const basePart = timeControl.split('+')[0].split('/').pop() ?? '';
  const m = /^\d+/.exec(basePart);
  if (!m) return null;
  const base = Number.parseInt(m[0], 10);
  if (base < 180) return 'bullet';
  if (base < 600) return 'blitz';
  if (base < 1800) return 'rapid';
  return 'classical';
}

/** Now as a canonical timestamp. */
export function nowIso(): string {
  return new Date().toISOString();
}
