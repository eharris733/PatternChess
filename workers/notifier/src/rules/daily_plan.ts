// daily_plan: reminders on, tactic/endgame positions due, not trained local
// today, account >= 20 h old, < 6 unanswered, and the last reminder older
// than 20 h (few_days: 2 d 20 h; after 3 unanswered: 6 d 20 h — the weekly
// back-off).
//
// Lapsed players (trained before, last training 2+ local days ago) are the
// win-back sequence's (rules/winback.ts isLapsed): daily_plan skips them, so
// a lapsed player gets the four win-back steps instead of a daily plan every
// day plus the weekly back-off. In practice daily_plan is now the day-after
// nudge for players who trained yesterday (when streak_at_risk doesn't
// apply) and the reminder for players who never trained (the back-off still
// governs them). When the win-back facts didn't load, the old rule applies.
import { atLeastAgo, DAY, HOUR, nullOrOlderThan } from './time';
import type { Rule } from './types';
import { isLapsed } from './winback';

export const dailyPlanRule: Rule = {
  kind: 'daily_plan',
  check: (ctx) => {
    const { f, now, local, unanswered, remindersOn } = ctx;
    return remindersOn &&
      f.due_now > 0 &&
      (f.last_drill_local_date ?? '') !== local.today &&
      !isLapsed(ctx) &&
      atLeastAgo(f.created_at, now, 20 * HOUR) &&
      unanswered < 6 &&
      nullOrOlderThan(
        f.last_reminder,
        now,
        unanswered >= 3 ? 6 * DAY + 20 * HOUR : f.email_reminders === 'few_days' ? 2 * DAY + 20 * HOUR : 20 * HOUR,
      )
      ? { kind: 'daily_plan' }
      : null;
  },
};
