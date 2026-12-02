// streak_saved (feature 11): "a streak freeze kept your streak", the day
// after freezes were spent. Freezes are spent when a player comes back after
// missed days (computeNextStreak); profile.updateStreak stamps that day
// (profiles.streak_freeze_spent_on, read by facts/streak.ts). The email goes
// out at the send hour 1 local day later (or 2, when another email took the
// first day), while the streak is alive, with reminders on. Once per freeze day:
//   { kind: 'streak_saved', dedupeKey: `streak_saved:<freezeUsedOn>`, meta: { freezeUsedOn, freezeDays } }
// Ordered before streak_at_risk: on that day it replaces the at-risk nudge
// (its copy says "train today" when they haven't yet).
import { daysBetween } from './time';
import type { Rule } from './types';

export const streakSavedRule: Rule = {
  kind: 'streak_saved',
  check: ({ extras, local, streak, remindersOn }) => {
    const s = extras.streak;
    if (!remindersOn || !s?.freezeUsedOn || streak <= 0) return null;
    const since = daysBetween(s.freezeUsedOn, local.today);
    if (since < 1 || since > 2) return null;
    const dedupeKey = `streak_saved:${s.freezeUsedOn}`;
    if (extras.sentKeys?.has(dedupeKey)) return null;
    return { kind: 'streak_saved', dedupeKey, meta: { freezeUsedOn: s.freezeUsedOn, freezeDays: s.freezeDays } };
  },
};
