// Feature 11: streak facts.
//   decision stage  StreakDecision for rules/streak_saved.ts: when freezes
//                   were last spent (profiles.streak_freeze_spent_on, 0016)
//                   and how many.
//   content stage   EmailData.streakFacts: longest streak, the streak length
//                   that banks the next freeze, the freeze notice facts.
//
// Freeze use is written where it happens: computeNextStreak spends freezes
// when a player comes back after missed days, recordStreakActivity passes
// `freezesUsed` to the profile.updateStreak RPC, and that RPC stamps
// streak_freeze_spent_on (the day they came back, local) and
// streak_freeze_spent_days. Nothing is inferred from date gaps. Profiles from
// before 0016 are NULL until their next freeze: no backlog on deploy.
import type { StreakFacts } from '../templates/types';
import { allForUsers } from './batch';
import type { ContentLoader, DecisionLoader } from './types';

/** A freeze is banked each time the streak reaches a multiple of this (src/services/streakService.ts). */
export const STREAK_FREEZE_EVERY_DAYS = 7;
/** Most freezes a player can bank (src/services/streakService.ts; profiles CHECK). */
export const MAX_STREAK_FREEZES = 2;

/** What rules/streak_saved.ts needs. */
export interface StreakDecision {
  /** Local date freezes were last spent (the day the player came back), null = none since 0016. */
  freezeUsedOn: string | null;
  /** How many that day spent (= missed days covered). */
  freezeDays: number;
}

/**
 * The streak length that banks the next freeze: the next multiple of 7 above
 * `streak`, or null while the player holds the maximum (computeNextStreak
 * only banks one below the cap).
 */
export function nextFreezeAt(streak: number, freezes: number): number | null {
  if (freezes >= MAX_STREAK_FREEZES) return null;
  const s = Math.max(0, Math.floor(streak));
  return (Math.floor(s / STREAK_FREEZE_EVERY_DAYS) + 1) * STREAK_FREEZE_EVERY_DAYS;
}

interface Row {
  user_id: string;
  longest: number | null;
  spent_on: string | null;
  spent_days: number | null;
}

function streakRows(db: D1Database, ids: readonly string[]): Promise<Row[]> {
  return allForUsers<Row>(
    db,
    ids,
    (ph) => `SELECT id AS user_id, longest_streak_days AS longest,
                    streak_freeze_spent_on AS spent_on, streak_freeze_spent_days AS spent_days
             FROM profiles WHERE id IN (${ph})`,
  );
}

export const streakDecisionLoader: DecisionLoader<'streak'> = {
  field: 'streak',
  async load(db, facts) {
    const out = new Map<string, StreakDecision>();
    // Only players who ever spent a freeze since 0016 (the rest have nothing to tell).
    for (const r of await streakRows(db, facts.map((f) => f.id))) {
      if (r.spent_on) out.set(r.user_id, { freezeUsedOn: r.spent_on, freezeDays: Number(r.spent_days) || 0 });
    }
    return out;
  },
};

export const streakFactsLoader: ContentLoader<'streakFacts'> = {
  field: 'streakFacts',
  kinds: ['streak_at_risk', 'streak_saved', 'weekly_report', 'milestone'],
  async load(db, rows) {
    const byId = new Map(rows.map((r) => [r.userId, r]));
    const out = new Map<string, StreakFacts>();
    for (const r of await streakRows(db, rows.map((x) => x.userId))) {
      const row = byId.get(r.user_id);
      if (!row) continue;
      const streak = row.decision.streak;
      out.set(r.user_id, {
        longest: Math.max(Number(r.longest) || 0, streak),
        nextFreezeAt: nextFreezeAt(streak, Number(row.facts.streak_freezes) || 0),
        freezeUsedOn: r.spent_on ?? null,
        ...(r.spent_on ? { freezeDays: Math.max(1, Number(r.spent_days) || 1) } : {}),
      });
    }
    return out;
  },
};
