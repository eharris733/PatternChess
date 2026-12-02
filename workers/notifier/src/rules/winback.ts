// winback (feature 4): players who trained before and stopped get up to four
// emails, at 2, 5, 10 and 21 local days after their last training, each a
// different angle (copy/winback/en.ts):
//   1  day 2–4    the queue grew while they were away
//   2  day 5–9    one position from their own games (d.featured)
//   3  day 10–20  progress that's waiting: positions one review from mastered
//   4  day 21–27  "should I stop emailing?" with a one-click pause (/pause)
// A step whose day was missed (another email that day, the send hour went by)
// goes out on a later day of its window; a step whose window passed is skipped.
// Each step sends once per lapse:
//   { kind: 'winback', dedupeKey: `winback:<last trained local date>:<step>`, meta: { step } }
// Training again starts a new lapse (a new date in the key). After step 4
// nothing goes out until they train again (daily_plan leaves lapsed players
// alone, see isLapsed), except the Sunday report while reports are on, and
// that stops too once the last training is more than 28 local days ago
// (rules/weekly_report.ts REPORT_RECENT_DAYS).
// Needs reminders on, positions due (like daily_plan: nothing to come back
// to, nothing to say), and ctx.extras.winback (facts/winback.ts); without the
// extras nothing fires.
import { winbackStepFor } from '../facts/winback';
import type { Rule, RuleContext } from './types';

/**
 * A player the win-back sequence owns: trained before, last training 2+
 * local days ago. Only when the win-back facts loaded (else daily_plan keeps
 * its old back-off, as before this feature).
 */
export function isLapsed(ctx: Pick<RuleContext, 'extras'>): boolean {
  const w = ctx.extras.winback;
  return w != null && w.lastTrainedLocal != null && w.daysAway != null && w.daysAway >= 2;
}

export const winbackRule: Rule = {
  kind: 'winback',
  check: ({ f, extras, remindersOn }) => {
    const w = extras.winback;
    if (!remindersOn || !w?.lastTrainedLocal || Number(f.due_now) <= 0) return null;
    const step = winbackStepFor(w.daysAway);
    if (step == null) return null;
    const dedupeKey = `winback:${w.lastTrainedLocal}:${step}`;
    if (extras.sentKeys?.has(dedupeKey)) return null;
    return { kind: 'winback', dedupeKey, meta: { step } };
  },
};
