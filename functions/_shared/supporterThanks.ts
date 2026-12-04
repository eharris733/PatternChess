import type { NotifierRpc } from './db';

/**
 * Asks the notifier Worker to send the Supporter thank-you now
 * (workers/notifier/src/supporterThanks.ts). Best effort and never throws:
 * the Worker decides whether the player is owed one (a new Supporter, once
 * only), and its hourly run sends any thank-you this call missed. No
 * NOTIFIER binding (local dev without the notifier) = nothing to do.
 */
export async function requestSupporterThanks(env: { NOTIFIER?: NotifierRpc }, userId: string): Promise<string> {
  if (!env.NOTIFIER?.sendSupporterThanks) return 'thanks: no binding';
  try {
    const res = await env.NOTIFIER.sendSupporterThanks(userId);
    return res.sent ? 'thanks: sent' : `thanks: ${res.reason ?? 'not sent'}`;
  } catch (err) {
    console.error('[supporter] thank-you request failed', err);
    return 'thanks: error';
  }
}
