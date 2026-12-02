// weekly_report: reports on, has trained (a drilled position, as before v2),
// trained within the last REPORT_RECENT_DAYS local days, local Sunday, none
// in 6 days. "Last training" is win-back's notion (facts/winback.ts
// lastTrainedLocal: the later of the streak date and the last drilled
// position, local date), so a player win-back has asked "should I stop
// emailing you?" (step 4, days 21–27) gets at most one more report, then
// nothing until they train again.
// Feature 10 may vary the content by day; the send day stays Sunday.
import { lastTrainedLocal } from '../facts/winback';
import { DAY, daysBetween, nullOrOlderThan } from './time';
import type { Rule } from './types';

/** A report goes only to players whose last training is at most this many local days ago. */
export const REPORT_RECENT_DAYS = 28;

export const weeklyReportRule: Rule = {
  kind: 'weekly_report',
  check: ({ f, now, local }) => {
    if (f.email_reports === 'off' || f.last_trained == null || local.isoDow !== 7) return null;
    if (!nullOrOlderThan(f.last_report, now, 6 * DAY)) return null;
    const last = lastTrainedLocal(f);
    if (last == null || daysBetween(last, local.today) > REPORT_RECENT_DAYS) return null;
    return { kind: 'weekly_report' };
  },
};
