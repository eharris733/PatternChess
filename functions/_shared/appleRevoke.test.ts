import { beforeAll, describe, expect, it, vi } from 'vitest';
import { appleClientSecret, linkedAppleSubject, revokeAppleAuthorization } from './appleRevoke';
import { openTestD1 } from './rpc/testD1';

const b64url = (s: string) => Buffer.from(s).toString('base64url');
const idToken = (sub: string) => `${b64url('{}')}.${b64url(JSON.stringify({ sub }))}.sig`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let publicKey: CryptoKey;
let env: { APPLE_APP_BUNDLE_ID: string; APPLE_TEAM_ID: string; APPLE_KEY_ID: string; APPLE_PRIVATE_KEY: string };

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  publicKey = pair.publicKey;
  const der = Buffer.from((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer).toString('base64');
  env = {
    APPLE_APP_BUNDLE_ID: 'com.patternchess.app',
    APPLE_TEAM_ID: 'TEAM123456',
    APPLE_KEY_ID: 'KEY1234567',
    APPLE_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\\n${der}\\n-----END PRIVATE KEY-----`,
  };
});

describe('appleClientSecret', () => {
  it('signs the claims Apple expects', async () => {
    const jwt = await appleClientSecret(
      { teamId: env.APPLE_TEAM_ID, keyId: env.APPLE_KEY_ID, clientId: env.APPLE_APP_BUNDLE_ID, privateKey: env.APPLE_PRIVATE_KEY },
      1_000_000,
    );
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
      iss: 'TEAM123456', iat: 1000, exp: 1300, aud: 'https://appleid.apple.com', sub: 'com.patternchess.app',
    });
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, publicKey, Buffer.from(s, 'base64url'), new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });
});

describe('revokeAppleAuthorization', () => {
  it('exchanges the code and revokes the refresh token', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ refresh_token: 'r1', id_token: idToken('apple-1') }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await revokeAppleAuthorization(env, 'code-1', 'apple-1', fetcher)).toBe('revoked');
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      'https://appleid.apple.com/auth/token', 'https://appleid.apple.com/auth/revoke',
    ]);
    expect(new URLSearchParams(fetcher.mock.calls[0][1].body).get('code')).toBe('code-1');
    expect(new URLSearchParams(fetcher.mock.calls[1][1].body).get('token')).toBe('r1');
  });

  it('leaves another Apple ID alone', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ refresh_token: 'r1', id_token: idToken('someone-else') }));
    expect(await revokeAppleAuthorization(env, 'code-1', 'apple-1', fetcher)).toBe('wrong_account');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('never throws, and is skipped without a key', async () => {
    const down = vi.fn().mockRejectedValue(new Error('down'));
    expect(await revokeAppleAuthorization(env, 'c', 'apple-1', down)).toBe('failed');
    expect(await revokeAppleAuthorization(env, 'c', 'apple-1', vi.fn().mockResolvedValue(json({}, 400)))).toBe('failed');
    const unused = vi.fn();
    expect(await revokeAppleAuthorization({ ...env, APPLE_PRIVATE_KEY: undefined }, 'c', 'apple-1', unused)).toBe('not_configured');
    expect(unused).not.toHaveBeenCalled();
  });
});

describe('linkedAppleSubject', () => {
  it('reads only the Apple account', async () => {
    const db = await openTestD1();
    const now = new Date().toISOString();
    db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run('u1', 'u1', 'u1@example.com', now, now);
    const add = db.sqlite.prepare('INSERT INTO account (id, accountId, providerId, userId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)');
    add.run('a1', 'g-1', 'google', 'u1', now, now);
    expect(await linkedAppleSubject(db, 'u1')).toBeNull();
    add.run('a2', 'apple-1', 'apple', 'u1', now, now);
    expect(await linkedAppleSubject(db, 'u1')).toBe('apple-1');
    db.close();
  });
});
