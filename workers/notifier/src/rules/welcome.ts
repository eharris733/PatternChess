// welcome: account < 2 days old, nothing sent yet, and either has positions
// or is >= 3 h old. Any hour. Dedupe key 'welcome': an overlapping run
// (cron + /admin/run, a re-delivered cron) can never send a second one.
import { atLeastAgo, DAY, HOUR, newerThan } from './time';
import type { Rule } from './types';

export const welcomeRule: Rule = {
  kind: 'welcome',
  check: ({ f, now }) =>
    !f.welcome_sent &&
    f.last_any == null &&
    newerThan(f.created_at, now, 2 * DAY) &&
    (f.live_total > 0 || atLeastAgo(f.created_at, now, 3 * HOUR))
      ? { kind: 'welcome', dedupeKey: 'welcome' }
      : null,
};
