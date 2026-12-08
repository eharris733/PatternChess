import type { AppEnv } from './db';
import { first } from './db';

/**
 * Deleting an account that signs in with Apple must also revoke Apple's token
 * (App Store rule 5.1.1(v)). The app asks Apple for a fresh authorization code
 * while deleting, so we store no Apple tokens: the code is exchanged for a
 * refresh token, which is revoked at once. Needs a Sign in with Apple key
 * (APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY); without one it's skipped.
 */

const APPLE = 'https://appleid.apple.com';

export type AppleRevokeResult = 'revoked' | 'not_configured' | 'wrong_account' | 'failed';

type RevokeEnv = Pick<AppEnv, 'APPLE_APP_BUNDLE_ID' | 'APPLE_TEAM_ID' | 'APPLE_KEY_ID' | 'APPLE_PRIVATE_KEY'>;

function base64Url(data: string | ArrayBuffer): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Apple's client secret: a short-lived ES256 JWT signed with the .p8 key. */
export async function appleClientSecret(
  input: { teamId: string; keyId: string; clientId: string; privateKey: string },
  now = Date.now(),
): Promise<string> {
  // Pasted secrets often carry literal "\n" instead of line breaks.
  const der = input.privateKey.replace(/\\n/g, '\n').replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(der), (c) => c.charCodeAt(0)),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const iat = Math.floor(now / 1000);
  const unsigned = [
    base64Url(JSON.stringify({ alg: 'ES256', kid: input.keyId })),
    base64Url(JSON.stringify({ iss: input.teamId, iat, exp: iat + 300, aud: APPLE, sub: input.clientId })),
  ].join('.');
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64Url(signature)}`;
}

/** The Apple user id linked to this account, or null. Read it before the account is deleted. */
export async function linkedAppleSubject(db: D1Database, userId: string): Promise<string | null> {
  const row = await first<{ accountId: string }>(
    db,
    "SELECT accountId FROM account WHERE userId = ? AND providerId = 'apple'",
    [userId],
  );
  return row?.accountId ?? null;
}

function subjectOf(idToken: string | undefined): string | null {
  try {
    const part = (idToken ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(part)) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

/** Never throws: a player's deletion goes through even when Apple is down. */
export async function revokeAppleAuthorization(
  env: RevokeEnv,
  code: string,
  subject: string,
  fetcher: typeof fetch = fetch,
): Promise<AppleRevokeResult> {
  const { APPLE_APP_BUNDLE_ID: clientId, APPLE_TEAM_ID: teamId, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: privateKey } = env;
  if (!clientId || !teamId || !keyId || !privateKey) return 'not_configured';
  try {
    const secret = await appleClientSecret({ teamId, keyId, clientId, privateKey });
    const post = (path: string, fields: Record<string, string>) =>
      fetcher(`${APPLE}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...fields }).toString(),
      });
    const exchanged = await post('/auth/token', { grant_type: 'authorization_code', code });
    if (!exchanged.ok) return 'failed';
    const tokens = (await exchanged.json()) as { refresh_token?: string; id_token?: string };
    // The id token comes straight from Apple over TLS, so its claims can be
    // read as is. Another Apple ID on the phone must not lose its sign-in.
    if (subjectOf(tokens.id_token) !== subject) return 'wrong_account';
    if (!tokens.refresh_token) return 'failed';
    const revoked = await post('/auth/revoke', { token: tokens.refresh_token, token_type_hint: 'refresh_token' });
    return revoked.ok ? 'revoked' : 'failed';
  } catch {
    return 'failed';
  }
}
