import { claimFounderSeat } from './baronOffers';
import { all, nowIso, run, scalar } from './db';

/**
 * Supporter subscriptions bought in the iOS app (StoreKit 2), D1
 * `apple_subscriptions` (migration 0010).
 *
 * The app sends each signed transaction (a JWS) to
 * `POST /api/iap/apple/verify`; App Store Server Notifications V2 post renewals,
 * expiries and refunds to `/api/iap/apple/notifications`. Both are verified
 * here: the JWS `x5c` chain must end in Apple Root CA - G3 (pinned by
 * SHA-256 fingerprint), each certificate must be signed by the next, the
 * intermediate and leaf must carry Apple's marker extensions, and the JWS
 * signature must verify with the leaf key. Pure WebCrypto (no node:crypto),
 * so it runs on Pages Functions.
 *
 * The perk rule everywhere becomes "Stripe PERK_STATUSES OR an active grant OR
 * an active Apple subscription" (hasSupporterPerks in supporterGrants.ts).
 */

export const APPLE_PRODUCT_IDS = ['patternchess_supporter_annual', 'patternchess_supporter_monthly_12'] as const;
export const DEFAULT_BUNDLE_ID = 'com.patternchess.app';

/** SHA-256 of Apple Root CA - G3 (DER), https://www.apple.com/certificateauthority/. */
export const APPLE_ROOT_CA_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';

const OID_LEAF_MARKER = hex('2a864886f76364060b01'); // 1.2.840.113635.100.6.11.1
const OID_INTERMEDIATE_MARKER = hex('2a864886f76364060201'); // 1.2.840.113635.100.6.2.1
const OID_ECDSA_SHA256 = '2a8648ce3d040302';
const OID_ECDSA_SHA384 = '2a8648ce3d040303';
const OID_P256 = '2a8648ce3d030107';
const OID_P384 = '2b81040022';

export class IapError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'IapError';
  }
}

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

function hex(s: string): Uint8Array {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function toHex(b: ArrayBuffer | Uint8Array): string {
  return [...(b instanceof Uint8Array ? b : new Uint8Array(b))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function base64UrlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function base64Decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function indexOf(hay: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Minimal DER reader (just what X.509 chain checks need)
// ---------------------------------------------------------------------------

interface Tlv {
  tag: number;
  start: number; // header start
  contentStart: number;
  end: number; // exclusive
}

function readTlv(buf: Uint8Array, off: number): Tlv {
  const tag = buf[off];
  let len = buf[off + 1];
  let p = off + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 4) throw new IapError('bad_cert', 'Unsupported DER length');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p + i];
    p += n;
  }
  const end = p + len;
  if (end > buf.length) throw new IapError('bad_cert', 'Truncated DER');
  return { tag, start: off, contentStart: p, end };
}

function children(buf: Uint8Array, parent: Tlv): Tlv[] {
  const out: Tlv[] = [];
  let p = parent.contentStart;
  while (p < parent.end) {
    const t = readTlv(buf, p);
    out.push(t);
    p = t.end;
  }
  return out;
}

interface ParsedCert {
  der: Uint8Array;
  tbs: Uint8Array;
  sigAlgOid: string;
  signature: Uint8Array; // DER Ecdsa-Sig-Value
  spki: Uint8Array;
  curve: 'P-256' | 'P-384';
  notBefore: Date;
  notAfter: Date;
}

function parseTime(buf: Uint8Array, t: Tlv): Date {
  const s = new TextDecoder().decode(buf.slice(t.contentStart, t.end));
  // UTCTime YYMMDDHHMMSSZ or GeneralizedTime YYYYMMDDHHMMSSZ
  const full = t.tag === 0x17 ? (Number(s.slice(0, 2)) >= 50 ? '19' : '20') + s : s;
  return new Date(
    Date.UTC(+full.slice(0, 4), +full.slice(4, 6) - 1, +full.slice(6, 8), +full.slice(8, 10), +full.slice(10, 12), +full.slice(12, 14)),
  );
}

export function parseCert(der: Uint8Array): ParsedCert {
  const cert = readTlv(der, 0);
  const [tbsT, algT, sigT] = children(der, cert);
  if (!tbsT || !algT || !sigT) throw new IapError('bad_cert', 'Not a certificate');
  const algOid = children(der, algT)[0];
  const sigAlgOid = toHex(der.slice(algOid.contentStart, algOid.end));
  // BIT STRING: first content byte = unused bits (0).
  const signature = der.slice(sigT.contentStart + 1, sigT.end);
  const tbsFields = children(der, tbsT);
  let i = tbsFields[0].tag === 0xa0 ? 1 : 0; // optional [0] version
  i += 2; // serialNumber, signature
  i += 1; // issuer
  const validity = children(der, tbsFields[i++]);
  i += 1; // subject
  const spkiT = tbsFields[i];
  const spki = der.slice(spkiT.start, spkiT.end);
  const spkiAlg = children(der, children(der, spkiT)[0]);
  const curveOid = spkiAlg[1] ? toHex(der.slice(spkiAlg[1].contentStart, spkiAlg[1].end)) : '';
  const curve = curveOid === OID_P256 ? 'P-256' : curveOid === OID_P384 ? 'P-384' : null;
  if (!curve) throw new IapError('bad_cert', 'Unsupported key type');
  return {
    der,
    tbs: der.slice(tbsT.start, tbsT.end),
    sigAlgOid,
    signature,
    spki,
    curve,
    notBefore: parseTime(der, validity[0]),
    notAfter: parseTime(der, validity[1]),
  };
}

/** DER Ecdsa-Sig-Value → IEEE P1363 r||s (what WebCrypto verifies). */
export function derToRawSignature(sig: Uint8Array, size: number): Uint8Array {
  const seq = readTlv(sig, 0);
  const [r, s] = children(sig, seq);
  const out = new Uint8Array(size * 2);
  const put = (t: Tlv, at: number) => {
    let bytes = sig.slice(t.contentStart, t.end);
    while (bytes.length > size && bytes[0] === 0) bytes = bytes.slice(1);
    if (bytes.length > size) throw new IapError('bad_cert', 'Bad signature integer');
    out.set(bytes, at + size - bytes.length);
  };
  put(r, 0);
  put(s, size);
  return out;
}

async function importKey(cert: ParsedCert): Promise<CryptoKey> {
  return crypto.subtle.importKey('spki', cert.spki, { name: 'ECDSA', namedCurve: cert.curve }, false, ['verify']);
}

/** True when `child` is signed by `issuer`'s key. */
export async function signedBy(child: ParsedCert, issuer: ParsedCert): Promise<boolean> {
  const hash = child.sigAlgOid === OID_ECDSA_SHA384 ? 'SHA-384' : child.sigAlgOid === OID_ECDSA_SHA256 ? 'SHA-256' : null;
  if (!hash) return false;
  const size = issuer.curve === 'P-384' ? 48 : 32;
  return crypto.subtle.verify(
    { name: 'ECDSA', hash },
    await importKey(issuer),
    derToRawSignature(child.signature, size),
    child.tbs,
  );
}

// ---------------------------------------------------------------------------
// JWS
// ---------------------------------------------------------------------------

export interface VerifyOptions {
  /** Accepted root fingerprints (hex SHA-256 of DER). Default: Apple Root CA - G3. */
  rootFingerprints?: string[];
  /**
   * Local StoreKit testing in Xcode signs with its own throwaway chain: accept
   * a JWS whose signature verifies with its own leaf key, without the Apple
   * chain. Only ever on for local dev (APPLE_IAP_ALLOW_XCODE=1).
   */
  allowXcode?: boolean;
  now?: Date;
}

/** Verifies an App Store JWS and returns its payload. Throws IapError. */
export async function verifyAppleJws<T = Record<string, unknown>>(jws: string, opts: VerifyOptions = {}): Promise<T> {
  const parts = typeof jws === 'string' ? jws.split('.') : [];
  if (parts.length !== 3) throw new IapError('bad_jws', 'Not a JWS');
  let header: { alg?: string; x5c?: string[] };
  let payload: T;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
  } catch {
    throw new IapError('bad_jws', 'Unreadable JWS');
  }
  if (header.alg !== 'ES256') throw new IapError('bad_jws', 'Unexpected algorithm');
  const x5c = Array.isArray(header.x5c) ? header.x5c : [];
  if (x5c.length === 0) throw new IapError('bad_chain', 'No certificate chain');
  const certs = x5c.map((c) => parseCert(base64Decode(c)));
  const leaf = certs[0];

  const now = opts.now ?? new Date();
  let chainOk = false;
  if (certs.length === 3) {
    const [, intermediate, root] = certs;
    const fp = toHex(await crypto.subtle.digest('SHA-256', root.der));
    const roots = opts.rootFingerprints ?? [APPLE_ROOT_CA_G3_SHA256];
    const inDate = (c: ParsedCert) => c.notBefore <= now && now <= c.notAfter;
    chainOk =
      roots.includes(fp) &&
      certs.every(inDate) &&
      indexOf(intermediate.tbs, OID_INTERMEDIATE_MARKER) >= 0 &&
      indexOf(leaf.tbs, OID_LEAF_MARKER) >= 0 &&
      (await signedBy(root, root)) &&
      (await signedBy(intermediate, root)) &&
      (await signedBy(leaf, intermediate));
  }
  if (!chainOk && !opts.allowXcode) throw new IapError('bad_chain', 'Certificate chain is not Apple’s');

  const ok = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    await importKey(leaf),
    base64UrlDecode(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new IapError('bad_signature', 'Signature does not verify');
  return payload;
}

// ---------------------------------------------------------------------------
// Transactions → rows
// ---------------------------------------------------------------------------

/** The JWSTransactionDecodedPayload fields we use. */
export interface AppleTransaction {
  transactionId: string;
  originalTransactionId: string;
  bundleId: string;
  productId: string;
  purchaseDate?: number;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  environment?: string;
  type?: string;
}

export interface AppleSubscriptionRow {
  original_transaction_id: string;
  user_id: string;
  product_id: string;
  environment: string;
  last_transaction_id: string;
  expires_at: string | null;
  revoked_at: string | null;
  status: string;
}

/** Checks a verified transaction is ours and turns it into the stored row. */
export function transactionRow(
  tx: AppleTransaction,
  userId: string,
  bundleId: string,
  statusOverride?: string,
): AppleSubscriptionRow {
  if (tx.bundleId !== bundleId) throw new IapError('wrong_app', 'Transaction is for another app');
  if (!(APPLE_PRODUCT_IDS as readonly string[]).includes(tx.productId)) throw new IapError('wrong_product', 'Unknown product');
  if (!tx.originalTransactionId || !tx.transactionId) throw new IapError('bad_transaction', 'Missing transaction ids');
  const expires = tx.expiresDate ? new Date(tx.expiresDate).toISOString() : null;
  const revoked = tx.revocationDate ? new Date(tx.revocationDate).toISOString() : null;
  return {
    original_transaction_id: String(tx.originalTransactionId),
    user_id: userId,
    product_id: tx.productId,
    environment: tx.environment ?? 'Production',
    last_transaction_id: String(tx.transactionId),
    expires_at: expires,
    revoked_at: revoked,
    status: statusOverride ?? (revoked ? 'revoked' : expires && expires > nowIso() ? 'active' : 'expired'),
  };
}

/**
 * Upsert by original transaction id. A subscription stays with the account
 * that first bought it: a later row naming another user is refused (someone
 * restoring on a second account doesn't move the perks).
 */
export async function upsertAppleSubscription(db: D1Database, row: AppleSubscriptionRow): Promise<'saved' | 'other_account'> {
  const owner = await scalar<string>(
    db,
    'SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?',
    [row.original_transaction_id],
  );
  if (owner && owner !== row.user_id) return 'other_account';
  const now = nowIso();
  await run(
    db,
    `INSERT INTO apple_subscriptions
       (original_transaction_id, user_id, product_id, environment, last_transaction_id, expires_at, revoked_at, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (original_transaction_id) DO UPDATE SET
       product_id = excluded.product_id,
       environment = excluded.environment,
       last_transaction_id = excluded.last_transaction_id,
       -- never move an expiry backwards (notifications can arrive out of order)
       expires_at = CASE WHEN apple_subscriptions.expires_at IS NULL OR excluded.expires_at > apple_subscriptions.expires_at
                         THEN excluded.expires_at ELSE apple_subscriptions.expires_at END,
       revoked_at = coalesce(excluded.revoked_at, apple_subscriptions.revoked_at),
       status = excluded.status,
       updated_at = excluded.updated_at`,
    [
      row.original_transaction_id,
      row.user_id,
      row.product_id,
      row.environment,
      row.last_transaction_id,
      row.expires_at,
      row.revoked_at,
      row.status,
      now,
      now,
    ],
  );
  // One of the first 100 Barons; App Store sandbox purchases count only among test payments.
  if (row.status === 'active') {
    await claimFounderSeat(db, { userId: row.user_id, live: row.environment === 'Production', source: 'apple' });
  }
  return 'saved';
}

/** Owner of a subscription we already know (notifications carry no session). */
export async function appleSubscriptionOwner(db: D1Database, originalTransactionId: string): Promise<string | null> {
  return scalar<string>(db, 'SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?', [originalTransactionId]);
}

/** End of the player's running App Store subscription, or null. */
export async function appleSubscriptionUntil(db: D1Database, userId: string, now = nowIso()): Promise<string | null> {
  return scalar<string>(
    db,
    `SELECT max(expires_at) FROM apple_subscriptions
      WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?`,
    [userId, now],
  );
}

/** Users (of `userIds`) with a running App Store subscription. */
export async function usersWithAppleSubscription(db: D1Database, userIds: readonly string[], now = nowIso()): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += 90) {
    const group = ids.slice(i, i + 90);
    const rows = await all<{ user_id: string }>(
      db,
      `SELECT DISTINCT user_id FROM apple_subscriptions
        WHERE user_id IN (${group.map(() => '?').join(', ')}) AND revoked_at IS NULL AND expires_at > ?`,
      [...group, now],
    );
    for (const r of rows) out.add(r.user_id);
  }
  return out;
}

/** App Store Server Notifications V2: the types that end perks at once. */
export const ENDING_NOTIFICATIONS = new Set(['REFUND', 'REVOKE']);
