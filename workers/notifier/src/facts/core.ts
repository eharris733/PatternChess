// The core per-player facts query (a port of the Postgres email_candidates()
// facts) plus the always-on loaders: dedupe keys already used (decision
// stage) and the last copy variant per kind (content stage).
//
// email_sends rows count whatever their status or holdout flag: a pending
// row (send in flight) or a holdout row (logged, not sent) still spaces the
// next email and counts as unanswered, so the holdout group follows the
// same schedule as everyone else.

import { all, first } from '../db';
import { DAY_KEY_PREFIX, REMINDER_KINDS, REPORT_KINDS } from '../rules/index';
import { allForUsers } from './batch';
import type { CandidateFacts, DecisionLoader, LoaderRow } from './types';

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const inList = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(', ');

const REMINDERS = inList(REMINDER_KINDS);
const REPORTS = inList(REPORT_KINDS);
const DUE_KINDS = "'tactic', 'endgame'";

/**
 * Per-player facts for the rules engine. `userId` null = every opted-in
 * player (the hourly run); a user id = that player whatever their opt-in
 * (admin preview / samples), like email_candidates(p_now, p_user).
 */
const FACTS_SQL = `
WITH base AS (
  SELECT p.id, p.created_at, p.email_reminders, p.email_reports, p.email_hour, p.email_hour_source,
         p.email_unsub_token, p.current_streak_days, p.last_drill_local_date,
         p.contact_email, p.contact_email_verified_at,
         coalesce(p.streak_freezes, 0) AS streak_freezes,
         coalesce(p.daily_positions_goal, 10) AS positions_goal,
         coalesce(p.daily_games_goal, 1) AS games_goal,
         p.commitment_level, p.daily_plan, p.onboarding_answers,
         -- An email sign-up is mailed only once it confirmed its address
         -- (email sign-in, 2026-12-03); Google and Apple accounts are verified.
         CASE WHEN u.emailVerified = 1 THEN nullif(u.email, '') END AS auth_email,
         p.display_name, p.lichess_username, p.chesscom_username, p.timezone, p.locale,
         p.events_state, p.events_country
  FROM profiles p
  JOIN "user" u ON u.id = p.id
  WHERE (?1 IS NULL AND p.email_opt_in = 1) OR p.id = ?1
),
sends AS (
  SELECT s.user_id,
         max(CASE WHEN s.kind <> 'confirm' THEN s.sent_at END) AS last_any,
         max(CASE WHEN s.kind IN (${REMINDERS}) THEN s.sent_at END) AS last_reminder,
         max(CASE WHEN s.kind IN (${REPORTS}) THEN s.sent_at END) AS last_report,
         max(CASE WHEN s.kind = 'confirm' THEN s.sent_at END) AS last_confirm,
         max(s.kind = 'ready') AS ready_sent,
         max(s.kind = 'welcome') AS welcome_sent
  FROM email_sends s
  WHERE s.user_id IN (SELECT id FROM base)
  GROUP BY s.user_id
),
pos AS (
  -- Openings are left out of "due", as in the daily plan's train step.
  SELECT b.user_id,
         sum(CASE WHEN b.next_drill_at <= ?2 AND b.retired_at IS NULL AND b.kind IN (${DUE_KINDS}) THEN 1 ELSE 0 END) AS due_now,
         sum(CASE WHEN b.retired_at IS NULL THEN 1 ELSE 0 END) AS live_total,
         max(b.last_drilled_at) AS last_trained
  FROM blunders b
  WHERE b.user_id IN (SELECT id FROM base)
  GROUP BY b.user_id
)
SELECT b.*,
       coalesce(pos.due_now, 0) AS due_now,
       coalesce(pos.live_total, 0) AS live_total,
       pos.last_trained,
       s.last_any, s.last_reminder, s.last_report, s.last_confirm,
       coalesce(s.ready_sent, 0) AS ready_sent,
       coalesce(s.welcome_sent, 0) AS welcome_sent,
       (SELECT count(*) FROM email_sends e
         WHERE e.user_id = b.id AND e.kind IN (${REMINDERS})
           AND (pos.last_trained IS NULL OR e.sent_at > pos.last_trained)) AS unanswered,
       (SELECT count(*) FROM blunders f
         WHERE f.user_id = b.id AND f.retired_at IS NULL AND f.kind IN (${DUE_KINDS})
           AND f.created_at > max(coalesce(s.last_any, ?3), ?4)) AS fresh_blunders
FROM base b
LEFT JOIN pos ON pos.user_id = b.id
LEFT JOIN sends s ON s.user_id = b.id
ORDER BY b.id`;

export async function candidateFacts(db: D1Database, now: Date, userId: string | null): Promise<CandidateFacts[]> {
  const t = now.getTime();
  return all<CandidateFacts>(db, FACTS_SQL, [userId, iso(t), iso(t - DAY), iso(t - 7 * DAY)]);
}

/** Total Elo gained by all players (landing_stats_cache, refreshed by the landing.stats RPC). */
export async function communityElo(db: D1Database): Promise<number> {
  const row = await first<{ payload: string }>(db, 'SELECT payload FROM landing_stats_cache WHERE id = 1');
  if (!row) return 0;
  try {
    const n = Math.round(Number((JSON.parse(row.payload) as { eloGained?: unknown }).eloGained));
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

/**
 * Decision stage: every once-only dedupe key a player already has. The
 * per-day keys (`day:…`, `confirm:…`, one per email sent) only guard against
 * overlapping runs and no rule looks them up, so they stay out of the set.
 */
export const sentKeysLoader: DecisionLoader<'sentKeys'> = {
  field: 'sentKeys',
  async load(db, facts) {
    const rows = await allForUsers<{ user_id: string; dedupe_key: string }>(
      db,
      facts.map((f) => f.id),
      (ph) => `SELECT user_id, dedupe_key FROM email_sends
               WHERE dedupe_key IS NOT NULL AND user_id IN (${ph})
                 AND dedupe_key NOT LIKE '${DAY_KEY_PREFIX}%' AND dedupe_key NOT LIKE 'confirm:%'`,
    );
    const out = new Map<string, Set<string>>();
    for (const r of rows) {
      const set = out.get(r.user_id) ?? new Set<string>();
      set.add(r.dedupe_key);
      out.set(r.user_id, set);
    }
    return out;
  },
};

/**
 * Content stage: the variant each player got last time for the kind being
 * rendered (email_sends.variant of their latest send of that kind), so the
 * copy engine can avoid repeating it.
 */
export async function loadLastVariants(db: D1Database, rows: readonly LoaderRow[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byKind = new Map<string, string[]>();
  for (const r of rows) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r.userId]);
  for (const [kind, ids] of byKind) {
    const found = await allForUsers<{ user_id: string; variant: string }>(
      db,
      ids,
      (ph) => `SELECT s.user_id, s.variant FROM email_sends s
               WHERE s.kind = ? AND s.variant IS NOT NULL AND s.user_id IN (${ph})
                 AND s.id = (SELECT max(x.id) FROM email_sends x
                             WHERE x.user_id = s.user_id AND x.kind = s.kind AND x.variant IS NOT NULL)`,
      [kind],
    );
    for (const f of found) out.set(f.user_id, f.variant);
  }
  return out;
}
