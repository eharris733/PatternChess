/**
 * Lichess private messages (POST https://lichess.org/inbox/{username}, with
 * no /api prefix: /api/inbox 404s; OAuth scope `msg:write`). Used only by the admin win-back RPC
 * `admin.sendLichessMessage`, one admin click per message.
 *
 * Failures answer 424 (failed dependency), never 5xx: Cloudflare swaps the
 * body of a 502/503 for its own error page, which hid Lichess's reason from
 * the panel. Each failure is also logged (`wrangler pages deployment tail`).
 */
import { RpcError, tooManyRequests } from './rpc/core';

export const LICHESS_FAILED = 424;

/** Lichess's error text: the JSON `error` field, else the body with any HTML stripped. */
export function lichessReason(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: unknown };
    if (typeof j.error === 'string') return j.error;
    if (j.error && typeof j.error === 'object') return JSON.stringify(j.error);
  } catch {
    // not JSON
  }
  return body
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/** POST https://lichess.org/inbox/{handle}; throws an RpcError carrying Lichess's reason. */
export async function sendLichessDm(token: string, handle: string, text: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`https://lichess.org/inbox/${encodeURIComponent(handle)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': 'PatternChess-winback/1.0',
      },
      body: new URLSearchParams({ text }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.warn(`[lichess inbox] ${handle}: no answer`, (e as Error).message);
    throw new RpcError(LICHESS_FAILED, 'lichess_unreachable', `Lichess didn't answer: ${(e as Error).message}`);
  }
  if (res.ok) return;
  const reason = lichessReason(await res.text().catch(() => ''));
  console.warn(`[lichess inbox] ${handle}: ${res.status} ${reason}`);
  if (res.status === 429) throw tooManyRequests('Lichess is rate limiting messages. Wait a minute and try again.');
  // Lichess's answer when the player doesn't accept new messages (their privacy
  // setting, or they blocked us); the caller marks the lead can't-message.
  if (res.status === 400 && /message was rejected/i.test(reason)) {
    throw new RpcError(
      LICHESS_FAILED,
      'lichess_closed',
      `${handle} doesn't accept new messages on Lichess. Marked can't message.`,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new RpcError(
      LICHESS_FAILED,
      'lichess_auth',
      `Lichess rejected the token (${res.status})${reason ? `: ${reason}` : ''}. It needs the msg:write scope.`,
    );
  }
  throw new RpcError(
    LICHESS_FAILED,
    'lichess_refused',
    `Lichess refused the message (${res.status})${reason ? `: ${reason}` : ''}`,
  );
}
