import { describe, expect, it } from 'vitest';
import {
  appRedirectUrl,
  bearerToken,
  isMobileProvider,
  issueGuestCode,
  isValidChallenge,
  issueMobileCode,
  MOBILE_CODE_TTL_S,
  MOBILE_GUEST_CODE_TTL_S,
  redeemGuestCode,
  redeemMobileCode,
  s256,
} from './mobileAuth';
import { hasSessionCredential } from './rpc/core';

function memoryKv() {
  const map = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    map,
    ttls,
    get: async (k: string) => map.get(k) ?? null,
    put: async (k: string, v: string, opts?: { expirationTtl?: number }) => {
      map.set(k, v);
      ttls.set(k, opts?.expirationTtl);
    },
    delete: async (k: string) => {
      map.delete(k);
    },
  } as unknown as KVNamespace & { map: Map<string, string>; ttls: Map<string, number | undefined> };
}

const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

describe('mobile auth handoff', () => {
  it('computes the RFC 7636 S256 challenge', async () => {
    // RFC 7636 appendix B test vector.
    expect(await s256(VERIFIER)).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(isValidChallenge('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(true);
    expect(isValidChallenge('short')).toBe(false);
    expect(isValidChallenge(null)).toBe(false);
  });

  it('redeems a code once with the right verifier', async () => {
    const kv = memoryKv();
    const code = await issueMobileCode(kv, 'session-token', await s256(VERIFIER));
    expect(kv.ttls.get(`mobile-auth:${code}`)).toBe(MOBILE_CODE_TTL_S);
    expect(await redeemMobileCode(kv, code, VERIFIER)).toEqual({ ok: true, token: 'session-token' });
    expect(await redeemMobileCode(kv, code, VERIFIER)).toEqual({ ok: false, reason: 'invalid_code' });
  });

  it('burns the code on a wrong verifier', async () => {
    const kv = memoryKv();
    const code = await issueMobileCode(kv, 'session-token', await s256(VERIFIER));
    const wrong = 'x'.repeat(43);
    expect(await redeemMobileCode(kv, code, wrong)).toEqual({ ok: false, reason: 'bad_verifier' });
    expect(await redeemMobileCode(kv, code, VERIFIER)).toEqual({ ok: false, reason: 'invalid_code' });
  });

  it('rejects junk codes and verifiers', async () => {
    const kv = memoryKv();
    expect(await redeemMobileCode(kv, undefined, VERIFIER)).toEqual({ ok: false, reason: 'invalid_code' });
    expect(await redeemMobileCode(kv, '../../etc', VERIFIER)).toEqual({ ok: false, reason: 'invalid_code' });
    const code = await issueMobileCode(kv, 't', await s256(VERIFIER));
    expect(await redeemMobileCode(kv, code, 42)).toEqual({ ok: false, reason: 'bad_verifier' });
  });

  it('builds app redirects and gates providers', () => {
    expect(appRedirectUrl({ code: 'abc' })).toBe('patternchess://auth?code=abc');
    expect(appRedirectUrl({ error: 'no session' })).toBe('patternchess://auth?error=no+session');
    expect(isMobileProvider('lichess', false)).toBe(true);
    expect(isMobileProvider('google', false)).toBe(false);
    expect(isMobileProvider('google', true)).toBe(true);
    expect(isMobileProvider('apple', true)).toBe(false);
    expect(isMobileProvider(null, true)).toBe(false);
  });
});

describe('mobile guest handoff', () => {
  it('trades a guest token for a one-time code', async () => {
    const kv = memoryKv();
    const code = await issueGuestCode(kv, 'guest-token.sig');
    expect(kv.ttls.get(`mobile-guest:${code}`)).toBe(MOBILE_GUEST_CODE_TTL_S);
    expect(code).not.toContain('guest-token');
    expect(await redeemGuestCode(kv, code)).toBe('guest-token.sig');
    expect(await redeemGuestCode(kv, code)).toBeNull();
  });

  it('ignores missing and junk codes', async () => {
    const kv = memoryKv();
    expect(await redeemGuestCode(kv, null)).toBeNull();
    expect(await redeemGuestCode(kv, '../x')).toBeNull();
    expect(await redeemGuestCode(kv, 'a'.repeat(43))).toBeNull();
  });

  it('never mixes guest codes with sign-in codes', async () => {
    const kv = memoryKv();
    const code = await issueGuestCode(kv, 'guest-token');
    expect(await redeemMobileCode(kv, code, VERIFIER)).toEqual({ ok: false, reason: 'invalid_code' });
    expect(await redeemGuestCode(kv, code)).toBe('guest-token');
  });

  it('reads the bearer token', () => {
    const req = (authorization?: string) =>
      new Request('https://patternchess.com/api/auth/mobile/guest', { headers: authorization ? { authorization } : {} });
    expect(bearerToken(req('Bearer abc.def'))).toBe('abc.def');
    expect(bearerToken(req('bearer abc'))).toBe('abc');
    expect(bearerToken(req('Basic abc'))).toBeNull();
    expect(bearerToken(req())).toBeNull();
  });
});

describe('RPC session credentials', () => {
  it('accepts a session cookie or a bearer token', () => {
    const req = (headers: Record<string, string>) => new Request('https://patternchess.com/api/rpc/x', { headers });
    expect(hasSessionCredential(req({ cookie: 'better-auth.session_token=abc' }))).toBe(true);
    expect(hasSessionCredential(req({ cookie: '__Secure-better-auth.session_token=abc' }))).toBe(true);
    expect(hasSessionCredential(req({ authorization: 'Bearer abc.def' }))).toBe(true);
    expect(hasSessionCredential(req({ authorization: 'Bearer ' }))).toBe(false);
    expect(hasSessionCredential(req({ authorization: 'Basic abc' }))).toBe(false);
    expect(hasSessionCredential(req({}))).toBe(false);
  });
});
