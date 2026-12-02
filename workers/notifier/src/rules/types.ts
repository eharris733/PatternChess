// Rule-engine types. A rule looks at one player's facts (RuleContext) and
// either claims this hour's email (RuleHit) or passes (null). rules/index.ts
// runs them in a fixed order; the first hit wins.

import type { CandidateFacts } from '../facts/types';
import type { LessonOpenDecision } from '../facts/lesson';
import type { MilestoneCandidate } from '../facts/milestones';
import type { SendHourDecision } from '../facts/sendHour';
import type { StreakDecision } from '../facts/streak';
import type { WinbackDecision } from '../facts/winback';
import type { EmailKind } from '../templates/types';
import type { LocalTime } from './time';

/**
 * Facts some rules need beyond the core query, loaded in batches for every
 * candidate BEFORE deciding (facts/index.ts DECISION_LOADERS). Each feature
 * owns its type in its facts file. Missing = not loaded (tests, or the
 * loader failed this run): rules must treat that as "don't fire".
 */
export interface DecisionExtras {
  /** Every email_sends.dedupe_key this player already has (facts/core.ts). */
  sentKeys?: ReadonlySet<string>;
  /** Feature 4: lapse + steps already sent (facts/winback.ts). */
  winback?: WinbackDecision;
  /** Feature 7: milestones reached and not yet emailed, best first (facts/milestones.ts). */
  milestones?: MilestoneCandidate[];
  /** Feature 11: a freeze spent recently, etc. (facts/streak.ts). */
  streak?: StreakDecision;
  /** Feature 12: the followed course's newly opened lesson (facts/lesson.ts). */
  lessonOpen?: LessonOpenDecision;
  /** Feature 8: the hour learned from when the player trains (facts/sendHour.ts). */
  sendHour?: SendHourDecision;
}

export interface RuleContext {
  f: CandidateFacts;
  /** ms since epoch. */
  now: number;
  local: LocalTime;
  /** Where the email would go: a confirmed contact address, else the sign-in address; null = none. */
  sendTo: string | null;
  /** The streak shown in emails: 0 unless the player trained today or yesterday. */
  streak: number;
  /** Reminder-kind sends since the last training. */
  unanswered: number;
  remindersOn: boolean;
  extras: DecisionExtras;
}

export interface RuleHit {
  kind: EmailKind;
  /** Once-only key, unique per user in email_sends (e.g. 'milestone:streak-30', 'winback:2026-11-20:3'). */
  dedupeKey?: string;
  /** Logged to email_sends.meta and handed to the content loaders (LoaderRow.decision.meta). */
  meta?: Record<string, unknown>;
}

export interface Rule {
  kind: EmailKind;
  check(ctx: RuleContext): RuleHit | null;
}

export interface Decision {
  kind: EmailKind | null;
  to_email: string | null;
  local: LocalTime;
  /** The streak shown in emails: 0 unless the player trained today or yesterday. */
  streak: number;
  firstName: string | null;
  dedupeKey: string | null;
  meta: Record<string, unknown> | null;
}
