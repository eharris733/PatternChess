// Everything the notifier reads or writes in the app D1 (`patternchess-app`).
// D1 ports of the Postgres functions the Worker used to call over PostgREST:
//   email_candidates / email_outbox  -> emailCandidates / emailOutbox
//                                       (facts/ + rules/)
//   email_report_data                -> reportData (facts/report.ts)
//   email_prefs_json                 -> prefsJson
//   email_prefs_by_token / email_update_prefs_by_token / email_unsubscribe /
//   email_confirm                    -> prefsByToken / updatePrefsByToken /
//                                       unsubscribeByToken / confirmEmail
// plus the email_confirmations writes. The email_sends log lives in sendLog.ts.
//
// Addresses come from better-auth's `user` table (Lichess sign-ins carry the
// placeholder `<id>@lichess.invalid`, which counts as no address).

import { first, stmt } from './db';
import { candidateFacts, communityElo } from './facts/core';
import { loadContent, loadDecisionExtras } from './facts/index';
import { reportDataMany } from './facts/report';
import type { LoaderRow } from './facts/types';
import type { OutboxData, OutboxRow } from './outbox';
import type { Prefs } from './pages';
import type { EventsLoader } from './events';
import { decide, eventsRegionFor, realEmail } from './rules/index';
import { isLocale, type EmailKind } from './templates/types';
import { insertSend } from './sendLog';

export { candidateFacts, communityElo } from './facts/core';
export { reportData, reportDataMany, type ReportData } from './facts/report';

const DAY = 86_400_000;

export interface CandidateOptions {
  /**
   * Fetches "Events near you" for a state (events.ts stateEventsLoader).
   * Omitted = no events lookups (tests, and anything that must stay offline).
   */
  loadEvents?: EventsLoader;
  /**
   * Single-user previews: the kind about to be rendered (instead of the
   * decided one), for its last variant. Content loaders run for every kind.
   */
  kind?: EmailKind;
}

/**
 * One row per player considered (kind null = nothing this hour), with the
 * template data. The report is attached for weekly_report rows, and always
 * when a single user is asked for (admin preview), as in Postgres; the same
 * goes for "Events near you" when the player saved a place (eventsRegionFor)
 * and for every feature's content (facts/index.ts).
 */
export async function emailCandidates(
  db: D1Database,
  now: Date,
  userId: string | null = null,
  opts: CandidateOptions = {},
): Promise<OutboxRow[]> {
  const [facts, elo] = await Promise.all([candidateFacts(db, now, userId), communityElo(db)]);
  const extras = await loadDecisionExtras(db, facts, now);
  const preview = userId !== null;
  const decided = facts.map((f) => ({ f, d: decide(f, now, extras.get(f.id)) }));
  // The week's numbers, batched for every weekly_report row (all rows in a preview).
  const reports = await reportDataMany(
    db,
    decided.filter(({ d }) => preview || d.kind === 'weekly_report').map(({ f }) => f.id),
    new Date(now.getTime() - 7 * DAY),
    now,
  );
  const rows: OutboxRow[] = [];
  const loaderRows: LoaderRow[] = [];
  for (const { f, d } of decided) {
    const data: OutboxData = {
      firstName: d.firstName,
      streak: d.streak,
      streakFreezes: Number(f.streak_freezes),
      lastDrillLocalDate: f.last_drill_local_date,
      localToday: d.local.today,
      localDow: d.local.isoDow,
      locale: isLocale(f.locale) ? f.locale : 'en',
      variantSeed: `${f.id}|${d.local.today}`,
      dueNow: Number(f.due_now),
      liveTotal: Number(f.live_total),
      positionsGoal: Number(f.positions_goal),
      gamesGoal: Number(f.games_goal),
      freshBlunders: Number(f.fresh_blunders),
      communityElo: elo,
    };
    const report = reports.get(f.id);
    if (report) data.report = report;
    const eventsRegion = eventsRegionFor(preview ? 'weekly_report' : d.kind, f);
    if (eventsRegion) {
      data.eventsRegion = eventsRegion;
      data.events = opts.loadEvents ? await opts.loadEvents(eventsRegion, d.local.today).catch(() => null) : null;
    }
    const kind = (preview ? opts.kind : undefined) ?? d.kind;
    // Content only for rows that will be rendered (an address, or a preview).
    if (kind && (preview || d.to_email)) loaderRows.push({ userId: f.id, facts: f, decision: d, kind });
    rows.push({
      user_id: f.id,
      kind: d.kind,
      to_email: d.to_email,
      unsub_token: f.email_unsub_token,
      dedupe_key: d.dedupeKey,
      meta: d.meta,
      data,
    });
  }
  const { content, lastVariants } = await loadContent(db, loaderRows, now, { everything: preview });
  for (const r of rows) {
    Object.assign(r.data, content.get(r.user_id) ?? {});
    const last = lastVariants.get(r.user_id);
    if (last) r.data.lastVariant = last;
  }
  return rows;
}

/** What the hourly run sends: candidates with a kind and an address. */
export async function emailOutbox(
  db: D1Database,
  now: Date,
  opts: CandidateOptions = {},
): Promise<Array<OutboxRow & { kind: EmailKind; to_email: string }>> {
  return (await emailCandidates(db, now, null, opts)).filter(
    (r): r is OutboxRow & { kind: EmailKind; to_email: string } => r.kind !== null && r.to_email !== null,
  );
}

// --- token pages -------------------------------------------------------------

/** e•••@gmail.com — the token pages must not leak a full address. */
export function maskEmail(email: string): string {
  return email.replace(/^(.)[^@]*(@.*)$/s, '$1•••$2');
}

export async function prefsJson(db: D1Database, userId: string): Promise<Prefs | null> {
  const p = await first<{
    email_opt_in: number;
    email_reminders: Prefs['reminders'];
    email_reports: Prefs['reports'];
    email_hour: number;
    contact_email: string | null;
    contact_email_verified_at: string | null;
    auth_email: string | null;
  }>(
    db,
    `SELECT p.email_opt_in, p.email_reminders, p.email_reports, p.email_hour,
            p.contact_email, p.contact_email_verified_at, u.email AS auth_email
     FROM profiles p JOIN "user" u ON u.id = p.id WHERE p.id = ?`,
    [userId],
  );
  if (!p) return null;
  return {
    optIn: !!p.email_opt_in,
    reminders: p.email_reminders,
    reports: p.email_reports,
    hour: Number(p.email_hour),
    email: maskEmail(p.contact_email ?? realEmail(p.auth_email) ?? ''),
    needsConfirm: p.contact_email != null && p.contact_email_verified_at == null,
  };
}

// Tokens are stored lowercase (Postgres compared uuids case-insensitively).
const tok = (t: string) => t.toLowerCase();

export async function prefsByToken(db: D1Database, token: string): Promise<Prefs | null> {
  const row = await first<{ id: string }>(db, 'SELECT id FROM profiles WHERE email_unsub_token = ?', [tok(token)]);
  return row ? prefsJson(db, row.id) : null;
}

export async function updatePrefsByToken(
  db: D1Database,
  token: string,
  prefs: { optIn: boolean; reminders: string; reports: string; hour: number },
): Promise<Prefs | null> {
  const row = await first<{ id: string }>(
    db,
    // A changed hour is the player's pick (send-time learning leaves it alone);
    // the form always posts the hour, so an unchanged one keeps its source.
    `UPDATE profiles SET email_opt_in = ?, email_reminders = ?, email_reports = ?, email_hour = ?,
            email_hour_source = CASE WHEN email_hour = ? THEN email_hour_source ELSE 'user' END
     WHERE email_unsub_token = ? RETURNING id`,
    [prefs.optIn, prefs.reminders, prefs.reports, prefs.hour, prefs.hour, tok(token)],
  );
  return row ? prefsJson(db, row.id) : null;
}

export async function unsubscribeByToken(db: D1Database, token: string, now = new Date()): Promise<Prefs | null> {
  const row = await first<{ id: string }>(
    db,
    'UPDATE profiles SET email_opt_in = 0, email_unsubscribed_at = ? WHERE email_unsub_token = ? RETURNING id',
    [now.toISOString(), tok(token)],
  );
  return row ? prefsJson(db, row.id) : null;
}

/** Marks the contact address confirmed (if it is still the one the link was for) and spends every link. */
export async function confirmEmail(db: D1Database, token: string, now = new Date()): Promise<Prefs | null> {
  const c = await first<{ user_id: string; email: string }>(
    db,
    'SELECT user_id, email FROM email_confirmations WHERE token = ?',
    [tok(token)],
  );
  if (!c) return null;
  await db.batch([
    stmt(db, 'UPDATE profiles SET contact_email_verified_at = ? WHERE id = ? AND contact_email = ?', [
      now.toISOString(),
      c.user_id,
      c.email,
    ]),
    stmt(db, 'DELETE FROM email_confirmations WHERE user_id = ?', [c.user_id]),
  ]);
  return prefsJson(db, c.user_id);
}

/** One live confirmation link per user: the newest replaces the rest. */
export async function newConfirmToken(db: D1Database, userId: string, email: string, now = new Date()): Promise<string> {
  const token = crypto.randomUUID();
  await db.batch([
    stmt(db, 'DELETE FROM email_confirmations WHERE user_id = ?', [userId]),
    stmt(db, 'INSERT INTO email_confirmations (token, user_id, email, created_at) VALUES (?, ?, ?, ?)', [
      token,
      userId,
      email,
      now.toISOString(),
    ]),
  ]);
  return token;
}

/** Logs a finished send in one statement (sendLog.ts insertSend with status 'sent'). */
export async function logSend(
  db: D1Database,
  row: { user_id: string; kind: EmailKind; to_email: string; provider_id: string | null },
  now = new Date(),
): Promise<void> {
  await insertSend(db, { ...row, status: 'sent' }, now);
}
