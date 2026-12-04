import type { AppEnv } from './db';
import { first } from './db';
import { mergeGuestInto } from './guestMerge';

/**
 * Email sign-in (2026-12-03): the links better-auth makes (confirm an address,
 * reset a password, a one-time sign-in link) go out through the notifier
 * Worker, which owns the Email Service binding (`NOTIFIER.sendAuthLink`,
 * workers/notifier/src/authEmail.ts). Without the binding (local dev without
 * scripts/dev-notifier.sh) the link is printed to the API log instead.
 */
export type AuthLinkKind = 'verify' | 'reset' | 'magic';

export async function sendAuthLink(env: AppEnv, kind: AuthLinkKind, to: string, url: string): Promise<void> {
  // Local and test runs print the link whenever it can't be mailed, so the
  // flow can be finished by hand.
  const local = env.AUTH_TEST_MODE === '1' || (env.BETTER_AUTH_URL ?? '').includes('localhost');
  const unsent = (why: string) => {
    if (local) console.log(`[auth] ${kind} link for ${to}: ${url}`);
    else console.error(`[auth] the ${kind} email to ${to} was not sent: ${why}`);
  };
  if (!env.NOTIFIER) return unsent('no NOTIFIER binding');
  try {
    const res = await env.NOTIFIER.sendAuthLink({ kind, to, url });
    if (!res.sent) unsent(res.reason ?? 'not sent');
  } catch (e) {
    unsent(e instanceof Error ? e.message : String(e));
  }
}

/** A real address someone typed, never our placeholders. */
export function isSignupEmail(email: unknown): email is string {
  return (
    typeof email === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    !/@(lichess|guest)\.invalid$/i.test(email.trim())
  );
}

/**
 * A guest who asks for an email sign-up or sign-in link finishes signing in
 * from the email — maybe in another browser or the phone's mail app, where
 * the guest session isn't. Park the guest under the address for a day; the
 * first session of that address's account claims it (`claimParkedGuest`).
 */
export const PARKED_GUEST_TTL_S = 60 * 60 * 24;
const parkKey = (email: string) => `guest-pending:${email.trim().toLowerCase()}`;

export async function parkGuest(kv: KVNamespace | undefined, email: string, guestId: string): Promise<void> {
  if (!kv) return;
  await kv.put(parkKey(email), guestId, { expirationTtl: PARKED_GUEST_TTL_S });
}

/**
 * On a real account's new session: merge the guest parked under its address
 * into it, unless that guest is the one signing in from this very browser
 * (`currentGuestId`: the anonymous plugin merges that one itself). Returns
 * the merged guest's id so the caller can delete it.
 */
export async function claimParkedGuest(
  env: AppEnv,
  userId: string,
  currentGuestId: string | null,
): Promise<string | null> {
  if (!env.AUTH_KV) return null;
  const user = await first<{ email: string; isAnonymous: number | null }>(
    env.DB,
    'SELECT email, isAnonymous FROM "user" WHERE id = ?',
    [userId],
  );
  if (!user || user.isAnonymous || !isSignupEmail(user.email)) return null;
  const key = parkKey(user.email);
  const guestId = await env.AUTH_KV.get(key);
  if (!guestId) return null;
  await env.AUTH_KV.delete(key);
  if (guestId === userId || guestId === currentGuestId) return null;
  const guest = await first<{ isAnonymous: number | null }>(env.DB, 'SELECT isAnonymous FROM "user" WHERE id = ?', [guestId]);
  if (!guest?.isAnonymous) return null;
  const res = await mergeGuestInto(env.DB, guestId, userId);
  console.log('[auth] parked guest merged', JSON.stringify({ returning: res.returning, moved: res.moved }));
  return guestId;
}
