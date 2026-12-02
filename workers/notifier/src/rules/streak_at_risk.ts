// streak_at_risk: reminders on, streak >= 2, last trained local yesterday,
// < 6 unanswered reminders.
import type { Rule } from './types';

export const streakAtRiskRule: Rule = {
  kind: 'streak_at_risk',
  check: ({ f, local, streak, unanswered, remindersOn }) =>
    remindersOn && streak >= 2 && f.last_drill_local_date === local.yesterday && unanswered < 6 ? { kind: 'streak_at_risk' } : null,
};
