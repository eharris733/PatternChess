// Feature 8: send-time learning. Reminders should land a little before the
// player usually sits down to train, not at a fixed 18:00.
//
// The learned hour (learnSendHour, pure):
//   1. Take the FIRST training session of each local day (training_sessions,
//      grouped by user + local_date) over the last LOOKBACK_DAYS, the newest
//      TRAINING_DAYS days at most: when they start training that day, so a
//      day with five sessions counts once.
//   2. Turn each start into the player's local hour with their current
//      profiles.timezone (Intl, per timestamp, so DST is handled: a player
//      who trains at 19:00 local all year keeps 19 across the switch).
//   3. Score every hour h as 2·count(h) + count(h−1) + count(h+1) (circular,
//      so 23 and 0 are neighbours): habits that straddle an hour boundary
//      (19:50, 20:10) still find their peak. Highest score wins; ties go to
//      the hour with more starts, then the earlier hour.
//   4. Not enough signal = null (the profile's email_hour stays in charge):
//      fewer than MIN_DAYS training days, or the peak's three-hour window
//      holds less than MIN_SHARE of the days (no habit to aim at).
//   5. Send SEND_LEAD_HOURS before the peak. A send hour outside
//      [EARLIEST_SEND_HOUR, LATEST_SEND_HOUR] is null too: never email at
//      night, whatever the night owls do.
//
// rules/sendHour.ts uses it unless email_hour_source = 'user'.
//
// Persistence (persistLearnedHours): once a day (the run at PERSIST_UTC_HOUR)
// the hourly cron writes the learned hour to profiles.email_hour with
// email_hour_source = 'auto' wherever it differs, so /profile and the
// Worker's /settings page show the hour emails actually go out. Never over
// 'user' (also guarded in the UPDATE itself). One statement per distinct hour
// and chunk of ≤ 90 ids, sent as one D1 batch.

import { all, stmt } from '../db';
import { localTime } from '../rules/time';
import { allForUsers, chunk } from './batch';
import type { CandidateFacts, DecisionLoader } from './types';

export interface SendHourDecision {
  /** Learned local hour 0–23 to send at, null = not enough data. */
  learnedHour: number | null;
}

const DAY = 86_400_000;
export const LOOKBACK_DAYS = 60;
export const TRAINING_DAYS = 30;
export const MIN_DAYS = 5;
export const MIN_SHARE = 0.4;
export const SEND_LEAD_HOURS = 1;
export const EARLIEST_SEND_HOUR = 6;
export const LATEST_SEND_HOUR = 22;
/** The hourly run (UTC hour) that also persists learned hours. */
export const PERSIST_UTC_HOUR = 4;

const mod24 = (h: number) => ((h % 24) + 24) % 24;

/**
 * The hour to send at (player's local time) from the first-session-of-day
 * start times (ISO UTC). Null = no clear habit, or it would mean a night email.
 */
export function learnSendHour(firstStarts: readonly string[], timezone: string | null): number | null {
  const counts = new Array<number>(24).fill(0);
  let n = 0;
  for (const iso of firstStarts) {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) continue;
    counts[localTime(new Date(t), timezone).hour]++;
    n++;
  }
  if (n < MIN_DAYS) return null;
  let best = 0;
  let bestScore = -1;
  for (let h = 0; h < 24; h++) {
    const score = 2 * counts[h] + counts[mod24(h - 1)] + counts[mod24(h + 1)];
    if (score > bestScore || (score === bestScore && counts[h] > counts[best])) {
      best = h;
      bestScore = score;
    }
  }
  const window = counts[mod24(best - 1)] + counts[best] + counts[mod24(best + 1)];
  if (window / n < MIN_SHARE) return null;
  const send = mod24(best - SEND_LEAD_HOURS);
  return send >= EARLIEST_SEND_HOUR && send <= LATEST_SEND_HOUR ? send : null;
}

interface StartRow {
  user_id: string;
  started_at: string;
}

/** First session start per local day, newest TRAINING_DAYS days within LOOKBACK_DAYS, per player. */
export async function firstStartsByUser(db: D1Database, ids: readonly string[], now: Date): Promise<Map<string, string[]>> {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY).toISOString();
  const rows = await allForUsers<StartRow>(
    db,
    ids,
    (ph) => `
      SELECT user_id, started_at FROM (
        SELECT user_id, min(started_at) AS started_at,
               row_number() OVER (PARTITION BY user_id ORDER BY local_date DESC) AS rn
        FROM training_sessions
        WHERE user_id IN (${ph}) AND started_at >= ? AND started_at <= ?
        GROUP BY user_id, local_date
      ) WHERE rn <= ${TRAINING_DAYS}`,
    [],
    [since, now.toISOString()],
  );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const list = out.get(r.user_id);
    if (list) list.push(r.started_at);
    else out.set(r.user_id, [r.started_at]);
  }
  return out;
}

/** Decision loader: every candidate who trained in the window gets { learnedHour } (null = keep email_hour). */
export const sendHourLoader: DecisionLoader<'sendHour'> = {
  field: 'sendHour',
  async load(db, facts, now) {
    const starts = await firstStartsByUser(
      db,
      facts.map((f) => f.id),
      now,
    );
    const out = new Map<string, SendHourDecision>();
    for (const f of facts) {
      const s = starts.get(f.id);
      if (s) out.set(f.id, { learnedHour: learnSendHour(s, f.timezone) });
    }
    return out;
  },
};

type HourFacts = Pick<CandidateFacts, 'id' | 'email_hour' | 'email_hour_source'>;

/** The profile writes for these learned hours: hour → player ids (never 'user' rows, never unchanged ones). */
export function learnedHourWrites(
  facts: readonly HourFacts[],
  learned: ReadonlyMap<string, SendHourDecision | undefined>,
): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const f of facts) {
    if (f.email_hour_source === 'user') continue;
    const h = learned.get(f.id)?.learnedHour;
    if (h == null || h === Number(f.email_hour)) continue;
    const ids = out.get(h);
    if (ids) ids.push(f.id);
    else out.set(h, [f.id]);
  }
  return out;
}

interface PersistRow {
  id: string;
  email_hour: number;
  email_hour_source: string;
  timezone: string | null;
}

/**
 * Writes the learned hour as profiles.email_hour (email_hour_source = 'auto')
 * for opted-in players whose hour wasn't picked by hand. Runs only at
 * PERSIST_UTC_HOUR unless `force`. Returns how many profiles changed.
 */
export async function persistLearnedHours(db: D1Database, now: Date, opts: { force?: boolean } = {}): Promise<number> {
  if (!opts.force && now.getUTCHours() !== PERSIST_UTC_HOUR) return 0;
  const players = await all<PersistRow>(
    db,
    `SELECT id, email_hour, email_hour_source, timezone FROM profiles
     WHERE email_opt_in = 1 AND email_hour_source <> 'user'`,
  );
  if (players.length === 0) return 0;
  const starts = await firstStartsByUser(
    db,
    players.map((p) => p.id),
    now,
  );
  const learned = new Map<string, SendHourDecision>();
  for (const p of players) {
    const s = starts.get(p.id);
    if (s) learned.set(p.id, { learnedHour: learnSendHour(s, p.timezone) });
  }
  const writes = learnedHourWrites(players, learned);
  const stmts: D1PreparedStatement[] = [];
  for (const [hour, ids] of writes) {
    for (const part of chunk(ids, 90)) {
      stmts.push(
        stmt(
          db,
          `UPDATE profiles SET email_hour = ?, email_hour_source = 'auto'
           WHERE email_hour_source <> 'user' AND id IN (${part.map(() => '?').join(', ')})`,
          [hour, ...part],
        ),
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
  let changed = 0;
  for (const ids of writes.values()) changed += ids.length;
  return changed;
}
