// Feature 4: the win-back sequence.
//   decision stage  WinbackDecision for rules/winback.ts (and daily_plan,
//                   which leaves lapsed players to it): the local date of
//                   the last training and the days since. Pure, from the
//                   core facts: no query.
//   content stage   EmailData.winback: the step, days away, the queue now
//                   vs when they stopped, new positions since, positions one
//                   review from mastered. One statement per chunk of players.
import { all } from '../db';
import { daysBetween, localTime } from '../rules/time';
import type { WinbackFacts } from '../templates/types';
import { allForUsers, chunk } from './batch';
import type { CandidateFacts, ContentLoader, DecisionLoader } from './types';

/** Days after the last training each step goes out (step 1 … 4). */
export const WINBACK_STEP_DAYS = [2, 5, 10, 21] as const;
/** The last day of a lapse a sequence may START (step 1); past it nothing new begins. */
export const WINBACK_LAST_DAY = 27;
/**
 * Minimum local days between two steps of one lapse. Matters when a sequence
 * starts late (a player who was already 5–27 days away when win-back shipped,
 * or whose step 1 was delayed): steps then go out in order, this far apart,
 * instead of jumping into the step their day count lands on.
 */
export const WINBACK_MIN_GAP_DAYS = 3;
/** Steps 2–4 of a sequence that started late may run until this day of the lapse. */
export const WINBACK_SEQUENCE_END_DAY = 45;

/**
 * What rules/winback.ts and rules/daily_plan.ts need. Set for every player
 * who has trained (absent = never trained, or not loaded: either way not lapsed).
 */
export interface WinbackDecision {
  /** Local date of the last training (start of the lapse), null = never trained. */
  lastTrainedLocal: string | null;
  /** Local days since then (0 = trained today), null = never trained. */
  daysAway: number | null;
  /** Highest win-back step already sent (or logged for the holdout) in THIS lapse, 0 = none. */
  lastStep?: number;
  /** When that step went out (ISO), null = none. */
  lastStepAt?: string | null;
}

/**
 * The player's last training day in their timezone: the later of the streak
 * date (profiles.last_drill_local_date, every drill surface) and the last
 * drilled position (blunders.last_drilled_at). Null = never trained.
 */
export function lastTrainedLocal(f: Pick<CandidateFacts, 'last_drill_local_date' | 'last_trained' | 'timezone'>): string | null {
  const fromDrill = f.last_trained && !Number.isNaN(Date.parse(f.last_trained)) ? localTime(new Date(f.last_trained), f.timezone).today : null;
  const fromStreak = f.last_drill_local_date || null;
  if (fromDrill && fromStreak) return fromDrill > fromStreak ? fromDrill : fromStreak;
  return fromDrill ?? fromStreak;
}

/** Which step a lapse of `daysAway` local days is in, null = none (not lapsed yet, or past the sequence). */
export function winbackStepFor(daysAway: number | null): WinbackFacts['step'] | null {
  if (daysAway == null || daysAway < WINBACK_STEP_DAYS[0] || daysAway > WINBACK_LAST_DAY) return null;
  for (let i = WINBACK_STEP_DAYS.length - 1; i >= 0; i--) {
    if (daysAway >= WINBACK_STEP_DAYS[i]) return (i + 1) as WinbackFacts['step'];
  }
  return null;
}

/**
 * The step to send now, null = none. Steps go out in order (1, 2, 3, 4), each
 * on or after its day (WINBACK_STEP_DAYS) and WINBACK_MIN_GAP_DAYS after the
 * previous one. A sequence starts (step 1) only within days 2–WINBACK_LAST_DAY
 * and a started one finishes by WINBACK_SEQUENCE_END_DAY. On time, that is
 * days 2, 5, 10, 21 as before; a late start gets step 1 first, never step 2–4
 * out of the blue, and never two steps a day apart.
 */
export function nextWinbackStep(w: WinbackDecision, now: number): WinbackFacts['step'] | null {
  if (w.daysAway == null) return null;
  const prev = w.lastStep ?? 0;
  if (prev >= WINBACK_STEP_DAYS.length) return null;
  const next = prev + 1;
  if (w.daysAway < WINBACK_STEP_DAYS[next - 1]) return null;
  if (next === 1) return w.daysAway <= WINBACK_LAST_DAY ? 1 : null;
  if (w.daysAway > WINBACK_SEQUENCE_END_DAY) return null;
  if (w.lastStepAt) {
    const since = now - Date.parse(w.lastStepAt);
    // A day of slack below the gap: the send hour can drift by an hour or two.
    if (Number.isFinite(since) && since < WINBACK_MIN_GAP_DAYS * 86_400_000 - 6 * 3_600_000) return null;
  }
  return next as WinbackFacts['step'];
}

export function winbackDecisionFor(f: CandidateFacts, now: Date): WinbackDecision {
  const last = lastTrainedLocal(f);
  return { lastTrainedLocal: last, daysAway: last ? daysBetween(last, localTime(now, f.timezone).today) : null };
}

export const winbackDecisionLoader: DecisionLoader<'winback'> = {
  field: 'winback',
  async load(db, facts, now) {
    const out = new Map<string, WinbackDecision>();
    for (const f of facts) {
      const w = winbackDecisionFor(f, now);
      if (w.lastTrainedLocal) out.set(f.id, { ...w, lastStep: 0, lastStepAt: null });
    }
    // Steps already sent in the current lapse (dedupe key winback:<lapse date>:<step>).
    const lapsed = [...out.entries()].filter(([, w]) => (w.daysAway ?? 0) >= WINBACK_STEP_DAYS[0]).map(([id]) => id);
    if (lapsed.length === 0) return out;
    const rows = await allForUsers<{ user_id: string; dedupe_key: string; sent_at: string }>(
      db,
      lapsed,
      (ph) => `SELECT user_id, dedupe_key, sent_at FROM email_sends
               WHERE kind = 'winback' AND dedupe_key IS NOT NULL AND user_id IN (${ph})`,
    );
    for (const r of rows) {
      const w = out.get(r.user_id);
      const m = /^winback:(\d{4}-\d{2}-\d{2}):([1-4])$/.exec(r.dedupe_key);
      if (!w || !m || m[1] !== w.lastTrainedLocal) continue;
      const step = Number(m[2]);
      if (step > (w.lastStep ?? 0)) w.lastStep = step;
      if (!w.lastStepAt || r.sent_at > w.lastStepAt) w.lastStepAt = r.sent_at;
    }
    return out;
  },
};

/**
 * When they stopped, as a timestamp: the last drilled position when it was on
 * the last training day, else the end of that day (UTC; close enough to
 * count what was due then).
 */
export function leftAt(f: Pick<CandidateFacts, 'last_drill_local_date' | 'last_trained' | 'timezone'>): string | null {
  const day = lastTrainedLocal(f);
  if (!day) return null;
  if (f.last_trained && localTime(new Date(f.last_trained), f.timezone).today === day) return f.last_trained;
  return `${day}T23:59:59.999Z`;
}

interface QueueRow {
  user_id: string;
  queue_now: number | null;
  queue_left: number | null;
  new_since: number | null;
  near: number | null;
  near_due: number | null;
  mastered: number | null;
}

const TRAIN_KINDS = "'tactic', 'endgame'";

export const winbackLoader: ContentLoader<'winback'> = {
  field: 'winback',
  kinds: ['winback'],
  async load(db, rows, now) {
    const nowIso = now.toISOString();
    const lapsed = rows
      .map((r) => ({ r, at: leftAt(r.facts), last: lastTrainedLocal(r.facts) }))
      .filter((x): x is { r: (typeof rows)[number]; at: string; last: string } => x.at != null && x.last != null);
    const out = new Map<string, WinbackFacts>();
    // Two parameters per player (id, left-at) plus now: 45 players per statement.
    for (const part of chunk(lapsed, 45)) {
      const values = part.map(() => '(?, ?)').join(', ');
      const found = await all<QueueRow>(
        db,
        `WITH l(user_id, left_at) AS (VALUES ${values})
         SELECT l.user_id,
                sum(CASE WHEN b.kind IN (${TRAIN_KINDS}) AND b.next_drill_at <= ? THEN 1 ELSE 0 END) AS queue_now,
                sum(CASE WHEN b.kind IN (${TRAIN_KINDS}) AND b.next_drill_at <= l.left_at AND b.created_at <= l.left_at THEN 1 ELSE 0 END) AS queue_left,
                sum(CASE WHEN b.kind IN (${TRAIN_KINDS}) AND b.created_at > l.left_at THEN 1 ELSE 0 END) AS new_since,
                sum(CASE WHEN b.cycle_number = 3 THEN 1 ELSE 0 END) AS near,
                sum(CASE WHEN b.cycle_number = 3 AND b.next_drill_at <= ? THEN 1 ELSE 0 END) AS near_due,
                sum(CASE WHEN b.cycle_number >= 4 THEN 1 ELSE 0 END) AS mastered
         FROM l JOIN blunders b ON b.user_id = l.user_id AND b.retired_at IS NULL
         GROUP BY l.user_id`,
        [...part.flatMap((x) => [x.r.userId, x.at]), nowIso, nowIso],
      );
      const byUser = new Map(found.map((f) => [f.user_id, f]));
      for (const { r, last } of part) {
        const q = byUser.get(r.userId);
        const daysAway = daysBetween(last, r.decision.local.today);
        const metaStep = Number(r.decision.meta?.step);
        const step = ([1, 2, 3, 4].includes(metaStep) ? metaStep : (winbackStepFor(daysAway) ?? 1)) as WinbackFacts['step'];
        out.set(r.userId, {
          step,
          daysAway,
          queueNow: Number(q?.queue_now) || 0,
          queueWhenLeft: Number(q?.queue_left) || 0,
          nearMastery: Number(q?.near) || 0,
          nearMasteryDue: Number(q?.near_due) || 0,
          newSinceLeft: Number(q?.new_since) || 0,
          mastered: Number(q?.mastered) || 0,
        });
      }
    }
    return out;
  },
};
