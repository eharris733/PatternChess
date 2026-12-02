// ready: positions exist, never trained, no ready yet, account 20 h .. 14 days old.
// Dedupe key 'ready' (once ever), so overlapping runs never send it twice.
import { atLeastAgo, DAY, HOUR, newerThan } from './time';
import type { Rule } from './types';

export const readyRule: Rule = {
  kind: 'ready',
  check: ({ f, now }) =>
    f.last_trained == null &&
    !f.ready_sent &&
    f.live_total > 0 &&
    atLeastAgo(f.created_at, now, 20 * HOUR) &&
    newerThan(f.created_at, now, 14 * DAY)
      ? { kind: 'ready', dedupeKey: 'ready' }
      : null,
};
