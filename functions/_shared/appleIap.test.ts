import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import chain from './fixtures/appleTestChain.json';
import {
  APPLE_ROOT_CA_G3_SHA256,
  appleSubscriptionUntil,
  base64UrlDecode,
  derToRawSignature,
  IapError,
  parseCert,
  signedBy,
  transactionRow,
  upsertAppleSubscription,
  usersWithAppleSubscription,
  verifyAppleJws,
  type AppleTransaction,
} from './appleIap';
import { hasSupporterPerks } from './supporterGrants';
import { openTestD1, type TestD1 } from './rpc/testD1';

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** A JWS shaped like the App Store's, signed by the test leaf. */
function makeJws(payload: object, x5c: string[] = chain.x5c, alg = 'ES256'): string {
  const head = b64url(JSON.stringify({ alg, x5c }));
  const body = b64url(JSON.stringify(payload));
  const key = createPrivateKey(chain.leafKeyPkcs8);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64url(sig)}`;
}

const testRoots = { rootFingerprints: [chain.rootFingerprint] };
const DAY = 86_400_000;

const tx = (over: Partial<AppleTransaction> = {}): AppleTransaction => ({
  transactionId: '2000000001',
  originalTransactionId: '2000000000',
  bundleId: 'com.patternchess.app',
  productId: 'patternchess_supporter_annual',
  purchaseDate: Date.now(),
  expiresDate: Date.now() + 365 * DAY,
  appAccountToken: 'u-alice',
  environment: 'Sandbox',
  ...over,
});

describe('verifyAppleJws', () => {
  it('accepts a JWS whose chain ends at a pinned root', async () => {
    const payload = await verifyAppleJws<AppleTransaction>(makeJws(tx()), testRoots);
    expect(payload.productId).toBe('patternchess_supporter_annual');
  });

  it("refuses the same chain against Apple's real root", async () => {
    await expect(verifyAppleJws(makeJws(tx()))).rejects.toMatchObject({ code: 'bad_chain' });
    expect(APPLE_ROOT_CA_G3_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a tampered payload', async () => {
    const [h, , s] = makeJws(tx()).split('.');
    const forged = `${h}.${b64url(JSON.stringify(tx({ expiresDate: Date.now() + 9999 * DAY })))}.${s}`;
    await expect(verifyAppleJws(forged, testRoots)).rejects.toMatchObject({ code: 'bad_signature' });
  });

  it('refuses a chain missing a certificate or out of order', async () => {
    await expect(verifyAppleJws(makeJws(tx(), chain.x5c.slice(0, 2)), testRoots)).rejects.toMatchObject({ code: 'bad_chain' });
    const swapped = [chain.x5c[1], chain.x5c[0], chain.x5c[2]];
    await expect(verifyAppleJws(makeJws(tx(), swapped), testRoots)).rejects.toBeInstanceOf(IapError);
  });

  it('refuses other algorithms and junk', async () => {
    await expect(verifyAppleJws(makeJws(tx(), chain.x5c, 'none'), testRoots)).rejects.toMatchObject({ code: 'bad_jws' });
    await expect(verifyAppleJws('nope', testRoots)).rejects.toMatchObject({ code: 'bad_jws' });
  });

  it('allowXcode skips the chain but still checks the signature', async () => {
    const leafOnly = makeJws(tx(), chain.x5c.slice(0, 1));
    await expect(verifyAppleJws(leafOnly, { allowXcode: true })).resolves.toMatchObject({ transactionId: '2000000001' });
    const [h, , s] = leafOnly.split('.');
    await expect(verifyAppleJws(`${h}.${b64url('{"x":1}')}.${s}`, { allowXcode: true })).rejects.toMatchObject({
      code: 'bad_signature',
    });
  });

  it("parses Apple's real root and checks its self-signature", async () => {
    const der = new Uint8Array(readFileSync(new URL('./fixtures/AppleRootCA-G3.cer', import.meta.url).pathname));
    const cert = parseCert(der);
    expect(cert.curve).toBe('P-384');
    expect(await signedBy(cert, cert)).toBe(true);
    const fp = Buffer.from(await crypto.subtle.digest('SHA-256', der)).toString('hex');
    expect(fp).toBe(APPLE_ROOT_CA_G3_SHA256);
  });

  it('converts DER signatures to raw r||s with padding', () => {
    // SEQUENCE { INTEGER 0x00ff (leading zero), INTEGER 0x01 }
    const der = new Uint8Array([0x30, 0x07, 0x02, 0x02, 0x00, 0xff, 0x02, 0x01, 0x01]);
    const raw = derToRawSignature(der, 4);
    expect([...raw]).toEqual([0, 0, 0, 0xff, 0, 0, 0, 1]);
    expect([...base64UrlDecode('AQI')]).toEqual([1, 2]);
  });
});

describe('transactionRow', () => {
  it('maps an active subscription', () => {
    const row = transactionRow(tx(), 'u-alice', 'com.patternchess.app');
    expect(row).toMatchObject({ original_transaction_id: '2000000000', status: 'active', revoked_at: null, environment: 'Sandbox' });
  });

  it('marks expired and revoked transactions', () => {
    expect(transactionRow(tx({ expiresDate: Date.now() - DAY }), 'u', 'com.patternchess.app').status).toBe('expired');
    expect(transactionRow(tx({ revocationDate: Date.now() }), 'u', 'com.patternchess.app').status).toBe('revoked');
  });

  it('refuses other apps and products', () => {
    expect(() => transactionRow(tx({ bundleId: 'com.other' }), 'u', 'com.patternchess.app')).toThrow(/another app/);
    expect(() => transactionRow(tx({ productId: 'coins' }), 'u', 'com.patternchess.app')).toThrow(/Unknown product/);
  });
});

describe('apple_subscriptions + perks', () => {
  let db: TestD1;

  function addUser(id: string) {
    const now = new Date().toISOString();
    db.sqlite
      .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
      .run(id, id, `${id}@example.com`, now, now);
  }

  beforeEach(async () => {
    db = await openTestD1();
    addUser('u-alice');
    addUser('u-bob');
  });
  afterEach(() => db.close());

  it('turns perks on while the subscription runs and off after it ends', async () => {
    expect(await hasSupporterPerks(db, 'u-alice')).toBe(false);
    await upsertAppleSubscription(db, transactionRow(tx(), 'u-alice', 'com.patternchess.app'));
    expect(await hasSupporterPerks(db, 'u-alice')).toBe(true);
    expect(await appleSubscriptionUntil(db, 'u-alice')).not.toBeNull();
    expect([...(await usersWithAppleSubscription(db, ['u-alice', 'u-bob']))]).toEqual(['u-alice']);
    const later = new Date(Date.now() + 400 * DAY).toISOString();
    expect(await hasSupporterPerks(db, 'u-alice', later)).toBe(false);
  });

  it('a refund ends perks at once', async () => {
    await upsertAppleSubscription(db, transactionRow(tx(), 'u-alice', 'com.patternchess.app'));
    await upsertAppleSubscription(db, transactionRow(tx({ revocationDate: Date.now() }), 'u-alice', 'com.patternchess.app'));
    expect(await hasSupporterPerks(db, 'u-alice')).toBe(false);
  });

  it('never moves an expiry backwards (out-of-order notifications)', async () => {
    await upsertAppleSubscription(db, transactionRow(tx({ transactionId: '3', expiresDate: Date.now() + 60 * DAY }), 'u-alice', 'com.patternchess.app'));
    await upsertAppleSubscription(db, transactionRow(tx({ transactionId: '2', expiresDate: Date.now() + 30 * DAY }), 'u-alice', 'com.patternchess.app'));
    const until = await appleSubscriptionUntil(db, 'u-alice');
    expect(new Date(until!).getTime()).toBeGreaterThan(Date.now() + 59 * DAY);
  });

  it('keeps a subscription on the account that bought it', async () => {
    await upsertAppleSubscription(db, transactionRow(tx(), 'u-alice', 'com.patternchess.app'));
    expect(await upsertAppleSubscription(db, transactionRow(tx(), 'u-bob', 'com.patternchess.app'))).toBe('other_account');
    expect(await hasSupporterPerks(db, 'u-bob')).toBe(false);
  });
});
