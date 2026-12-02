// milestone (feature 7): a first mastered position, a path rung, a
// 7/30/100-day streak, a rare achievement, reached in the last few days
// (facts/milestones.ts, best first). Each milestone sends once:
//   { kind: 'milestone', dedupeKey: `milestone:<id>`, meta: { milestone: <id> } }
// for the first ctx.extras.milestones entry whose key is not in
// ctx.extras.sentKeys. Not a reminder kind: the holdout group gets it too.
// Goes out while either reminders or reports are on (a player who switched
// both off asked for no recurring mail; the opt-in itself is checked upstream).
// On the weekly report's day it waits a day: milestone is ordered before
// weekly_report, and the report has no other day (the facts window is 72 h,
// so the milestone still goes out on Monday).
import type { Rule } from './types';
import { weeklyReportRule } from './weekly_report';

export const milestoneRule: Rule = {
  kind: 'milestone',
  check: (ctx) => {
    const { f, extras } = ctx;
    if (!extras.milestones?.length) return null;
    if (f.email_reminders === 'off' && f.email_reports === 'off') return null;
    if (weeklyReportRule.check(ctx)) return null;
    const sent = extras.sentKeys ?? new Set<string>();
    for (const m of extras.milestones) {
      const dedupeKey = `milestone:${m.id}`;
      if (!sent.has(dedupeKey)) return { kind: 'milestone', dedupeKey, meta: { milestone: m.id } };
    }
    return null;
  },
};
