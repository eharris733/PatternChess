/**
 * OAuth sign-in for the iOS app (Google + Lichess through better-auth's
 * redirect flow, no extra client ids).
 *
 * 1. The app makes a PKCE pair and opens
 *    `/api/auth/mobile/start?provider=<p>&challenge=<S256(verifier)>` in an
 *    ephemeral ASWebAuthenticationSession.
 * 2. `start` begins better-auth's social sign-in with
 *    `callbackURL=/api/auth/mobile/finish?c=<challenge>` and redirects to the
 *    provider (forwarding better-auth's state cookie).
 * 3. After the provider, better-auth sets the session cookie and lands on
 *    `finish`, which stores a one-time code → { session token, challenge } in
 *    AUTH_KV for 60 s and redirects to `patternchess://auth?code=<code>`.
 * 4. The app posts `{ code, verifier }` to `/api/auth/mobile/exchange` and gets
 *    the session token, which it keeps in the Keychain and sends as
 *    `Authorization: Bearer` (better-auth's bearer plugin).
 *
 * The code alone is useless: another app that registers the same URL scheme
 * and intercepts it can't redeem it without the verifier, which never leaves
 * the PatternChess app.
 *
 * Guests (2026-12-03): a guest on the phone signs up through the same flow, but
 * the ephemeral browser has no guest session, so better-auth's anonymous plugin
 * can't link the two. The app first posts to `/api/auth/mobile/guest` with its
 * guest bearer token and gets a one-time code (the token itself never goes in a
 * URL), then opens `start?…&guest=<code>`. `start` redeems it and sends the
 * guest token on its internal `/sign-in/social`, where the plugin stores the
 * guest id in the OAuth state; the callback then merges the guest into the
 * real account (onLinkAccount → guestMerge.ts) and deletes it.
 */

export const MOBILE_SCHEME = 'patternchess';
export const MOBILE_CODE_TTL_S = 60;
const KV_PREFIX = 'mobile-auth:';
/** Providers the mobile start endpoint accepts (Apple signs in natively instead). */
export const MOBILE_OAUTH_PROVIDERS = ['google', 'lichess'] as const;
export type MobileOAuthProvider = (typeof MOBILE_OAUTH_PROVIDERS)[number];

/** S256 PKCE challenge: 43 base64url chars (RFC 7636). */
export function isValidChallenge(challenge: string | null | undefined): challenge is string {
  return !!challenge && /^[A-Za-z0-9_-]{43}$/.test(challenge);
}

/** RFC 7636 verifier: 43–128 unreserved chars. */
export function isValidVerifier(verifier: unknown): verifier is string {
  return typeof verifier === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier);
}

export function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function s256(verifier: string): Promise<string> {
  return base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

export function randomCode(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** `patternchess://auth?…` — where every finish (success or error) sends the browser. */
export function appRedirectUrl(params: Record<string, string>): string {
  return `${MOBILE_SCHEME}://auth?${new URLSearchParams(params).toString()}`;
}

type CodeStore = Pick<KVNamespace, 'get' | 'put' | 'delete'>;

interface StoredCode {
  token: string;
  challenge: string;
}

/** Store a one-time code for this session token, bound to the PKCE challenge. */
export async function issueMobileCode(kv: CodeStore, token: string, challenge: string): Promise<string> {
  const code = randomCode();
  const value: StoredCode = { token, challenge };
  await kv.put(KV_PREFIX + code, JSON.stringify(value), { expirationTtl: MOBILE_CODE_TTL_S });
  return code;
}

export type RedeemResult = { ok: true; token: string } | { ok: false; reason: 'invalid_code' | 'bad_verifier' };

/**
 * Redeem a code once: it is deleted on the first attempt whatever the outcome,
 * so a wrong verifier burns it.
 */
export async function redeemMobileCode(kv: CodeStore, code: unknown, verifier: unknown): Promise<RedeemResult> {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(code)) return { ok: false, reason: 'invalid_code' };
  const key = KV_PREFIX + code;
  const raw = await kv.get(key);
  if (raw === null) return { ok: false, reason: 'invalid_code' };
  await kv.delete(key);
  let stored: StoredCode;
  try {
    stored = JSON.parse(raw) as StoredCode;
  } catch {
    return { ok: false, reason: 'invalid_code' };
  }
  if (!isValidVerifier(verifier) || (await s256(verifier)) !== stored.challenge) {
    return { ok: false, reason: 'bad_verifier' };
  }
  return { ok: true, token: stored.token };
}

const GUEST_KV_PREFIX = 'mobile-guest:';
export const MOBILE_GUEST_CODE_TTL_S = 120;

/** A one-time code standing for a guest's session token (see the header). */
export async function issueGuestCode(kv: CodeStore, guestToken: string): Promise<string> {
  const code = randomCode();
  await kv.put(GUEST_KV_PREFIX + code, guestToken, { expirationTtl: MOBILE_GUEST_CODE_TTL_S });
  return code;
}

/** The guest token behind a code, once; null for a missing, used or junk code. */
export async function redeemGuestCode(kv: CodeStore, code: unknown): Promise<string | null> {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(code)) return null;
  const key = GUEST_KV_PREFIX + code;
  const token = await kv.get(key);
  if (token === null) return null;
  await kv.delete(key);
  return token;
}

/** The token in `Authorization: Bearer <token>`, or null. */
export function bearerToken(request: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  return m ? m[1] : null;
}

export function isMobileProvider(p: string | null, googleEnabled: boolean): p is MobileOAuthProvider {
  if (p === 'lichess') return true;
  return p === 'google' && googleEnabled;
}
