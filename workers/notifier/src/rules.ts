// Barrel: the rules live in rules/ (index.ts = order + decide, one file per
// kind, time.ts, sendHour.ts, types.ts). Kept so './rules' imports work.
export {
  ANY_HOUR_RULES,
  decide,
  decideHit,
  eventsRegionFor,
  firstNameOf,
  PLACEHOLDER_EMAIL_DOMAIN,
  realEmail,
  REMINDER_KINDS,
  REPORT_KINDS,
  ruleContext,
  SEND_HOUR_RULES,
} from './rules/index';
export { localTime, validTimezone, type LocalTime } from './rules/time';
export { isSendHour, sendHourFor } from './rules/sendHour';
export type { Decision, DecisionExtras, Rule, RuleContext, RuleHit } from './rules/types';
export type { CandidateFacts } from './facts/types';
