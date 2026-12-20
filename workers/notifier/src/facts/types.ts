// Facts types: the core per-player row (core.ts) and the loader contracts
// every feature module implements (registered in facts/index.ts).

import type { Decision, DecisionExtras } from '../rules/types';
import type { ContentField, ContentFields, EmailKind } from '../templates/types';

/** Per-player facts gathered by core.ts (snake_case = straight from SQL). */
export interface CandidateFacts {
  id: string;
  created_at: string | null;
  email_reminders: string;
  email_reports: string;
  email_hour: number;
  /** Who picked email_hour: 'default' | 'user' | 'auto' (0013; feature 8). */
  email_hour_source: string;
  email_unsub_token: string;
  current_streak_days: number;
  last_drill_local_date: string | null;
  contact_email: string | null;
  contact_email_verified_at: string | null;
  streak_freezes: number;
  positions_goal: number;
  games_goal: number;
  /** profiles.commitment_level (casual / regular / … / custom); null = the default plan. Optional for older fixtures. */
  commitment_level?: string | null;
  /** profiles.daily_plan JSON (0028): the player's own goals, order and counts; null = the default plan. */
  daily_plan?: string | null;
  /** profiles.onboarding_answers JSON (0012): its `focus` orders the default plan. */
  onboarding_answers?: string | null;
  /** better-auth user.email (placeholder for Lichess = no address). */
  auth_email: string | null;
  display_name: string | null;
  lichess_username: string | null;
  chesscom_username: string | null;
  timezone: string | null;
  /** Email language (profiles.locale, 0013); null = English. */
  locale: string | null;
  /** Saved US state for OTB events (profiles.events_state); null = never picked. */
  events_state: string | null;
  /** Saved events country (profiles.events_country: 'US', 'CA', 'GB-ENG'); null = never picked. */
  events_country: string | null;
  due_now: number;
  live_total: number;
  last_trained: string | null;
  last_any: string | null;
  last_reminder: string | null;
  last_report: string | null;
  last_confirm: string | null;
  ready_sent: boolean | number;
  welcome_sent: boolean | number;
  /** Reminder-kind sends after the last training (all of them if never trained). */
  unanswered: number;
  /** Live tactic/endgame positions created since max(last email (or 1 day ago), 7 days ago). */
  fresh_blunders: number;
}

/**
 * A decision-stage loader: runs for EVERY candidate of the run (hundreds of
 * players), before the rules, so keep it to one or two batched statements
 * (facts/batch.ts). Returns one entry per player it has facts for; players
 * missing from the map get `undefined` for the field.
 */
export interface DecisionLoader<F extends keyof DecisionExtras = keyof DecisionExtras> {
  field: F;
  load(db: D1Database, facts: readonly CandidateFacts[], now: Date): Promise<Map<string, NonNullable<DecisionExtras[F]>>>;
}

/** One player whose email is being built. */
export interface LoaderRow {
  userId: string;
  facts: CandidateFacts;
  decision: Decision;
  /** The kind being rendered (decision.kind, or the kind asked for in an admin preview). */
  kind: EmailKind;
}

/**
 * A content-stage loader: runs after the rules, only for rows whose kind is
 * in `kinds` (every row in a single-user preview), and fills EmailData[field].
 */
export interface ContentLoader<F extends ContentField = ContentField> {
  field: F;
  kinds: readonly EmailKind[];
  load(db: D1Database, rows: readonly LoaderRow[], now: Date): Promise<Map<string, NonNullable<ContentFields[F]>>>;
}
