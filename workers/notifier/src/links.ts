// Click tracking (feature 14). Every app link in an email that has an
// email_sends id goes through the Worker:
//
//   https://email.patternchess.com/r/<sendId>/<linkKey>?to=<app path>&s=<sig>
//
// GET records one email_clicks row (send_id, user_id from the send, link =
// key) and 302s to APP_URL + path, adding `ev=<sendId>` (the path already
// carries the utm params). `s` is HMAC-SHA256(secret, "<sendId>|<key>|<path>")
// cut to 16 bytes, base64url: ids can't be enumerated to fake clicks and the
// path can't be swapped. A bad or missing signature still redirects, to the
// app home, without a row. HEAD (link scanners) redirects without a row.
//
// Secret: LINK_SECRET when set, else ADMIN_SECRET (already a Worker secret),
// else a fixed dev value; it is domain-separated from either by a label.
// Changing it breaks old links' signatures (they then land on the home page,
// untracked).

import { base64url, hmacSha256 } from './hash';
import { LINK_KEYS, type LinkKey } from './templates/types';

export function linkSecret(env: { LINK_SECRET?: string; ADMIN_SECRET?: string }): string {
  return `patternchess-email-links:${env.LINK_SECRET || env.ADMIN_SECRET || 'dev-link-secret'}`;
}

/**
 * Signs board image URLs (board/url.ts): the same secret as the click links,
 * under its own label. Changing it breaks the images in emails already sent.
 */
export function boardSecret(env: { LINK_SECRET?: string; ADMIN_SECRET?: string }): string {
  return `patternchess-email-boards:${env.LINK_SECRET || env.ADMIN_SECRET || 'dev-link-secret'}`;
}

export function signClick(secret: string, sendId: number, key: string, path: string): string {
  return base64url(hmacSha256(secret, `${sendId}|${key}|${path}`).subarray(0, 16));
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** An app path we will redirect to: absolute path on the app origin, never `//host`. */
export function safeAppPath(path: string | null): path is string {
  return !!path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') && path.length <= 2000;
}

export function trackedUrl(emailBase: string, secret: string, sendId: number, key: LinkKey, path: string): string {
  const sig = signClick(secret, sendId, key, path);
  return `${emailBase}/r/${sendId}/${key}?to=${encodeURIComponent(path)}&s=${sig}`;
}

/** Adds `name=value` to an app path or URL. */
export function withParam(pathOrUrl: string, name: string, value: string): string {
  const hash = pathOrUrl.indexOf('#');
  const base = hash >= 0 ? pathOrUrl.slice(0, hash) : pathOrUrl;
  const frag = hash >= 0 ? pathOrUrl.slice(hash) : '';
  return `${base}${base.includes('?') ? '&' : '?'}${name}=${encodeURIComponent(value)}${frag}`;
}

export interface ClickRequest {
  sendId: number;
  key: LinkKey;
  path: string;
}

/** Parses and verifies /r/<sendId>/<key>?to=&s=. null = bad link or signature. */
export function verifyClick(url: URL, secret: string): ClickRequest | null {
  const m = /^\/r\/(\d{1,15})\/([a-z_]{1,20})$/.exec(url.pathname);
  if (!m) return null;
  const sendId = Number(m[1]);
  const key = m[2] as LinkKey;
  if (!(LINK_KEYS as readonly string[]).includes(key)) return null;
  const path = url.searchParams.get('to');
  const sig = url.searchParams.get('s') ?? '';
  if (!safeAppPath(path)) return null;
  if (!sameString(signClick(secret, sendId, key, path), sig)) return null;
  return { sendId, key, path };
}

/**
 * The /r/ handler. Records the click (GET only, signed links only), then
 * redirects. A failed insert never blocks the redirect.
 */
export async function handleClick(
  req: Request,
  url: URL,
  env: { DB: D1Database; APP_URL: string; LINK_SECRET?: string; ADMIN_SECRET?: string },
  now = new Date(),
): Promise<Response> {
  const app = env.APP_URL.replace(/\/$/, '');
  const click = verifyClick(url, linkSecret(env));
  if (!click) return redirect(`${app}/`);
  if (req.method === 'GET') {
    try {
      await env.DB.prepare(
        `INSERT INTO email_clicks (send_id, user_id, link, clicked_at)
         SELECT id, user_id, ?, ? FROM email_sends WHERE id = ?`,
      )
        .bind(click.key, now.toISOString(), click.sendId)
        .run();
    } catch (err) {
      console.error('[notifier] click insert failed', err);
    }
  }
  return redirect(`${app}${withParam(click.path, 'ev', String(click.sendId))}`);
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
}
