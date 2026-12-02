import { describe, expect, it } from 'vitest';
import { base64url, hash32, hmacSha256, sha256 } from './hash';

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('sha256 / hmac', () => {
  it('matches WebCrypto for assorted lengths', async () => {
    for (const len of [0, 1, 55, 56, 63, 64, 65, 200, 1000]) {
      const data = new Uint8Array(len).map((_, i) => (i * 31 + 7) & 255);
      const ref = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
      expect(hex(sha256(data))).toBe(hex(ref));
    }
  });

  it('HMAC matches WebCrypto, short and long keys', async () => {
    for (const key of ['k', 'x'.repeat(64), 'y'.repeat(100)]) {
      const msg = '12345|train|/training?utm_source=email';
      const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const ref = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
      expect(hex(hmacSha256(key, msg))).toBe(hex(ref));
    }
  });

  it('base64url has no padding or +/', () => {
    expect(base64url(new Uint8Array([251, 255, 191]))).toBe('-_-_');
  });

  it('hash32 is stable', () => {
    expect(hash32('abc')).toBe(hash32('abc'));
    expect(hash32('abc')).not.toBe(hash32('abd'));
  });
});
