/**
 * Lichess private messages (POST https://lichess.org/api/inbox/{username},
 * OAuth scope `msg:write`). Used only by the admin win-back RPC
 * `admin.sendLichessMessage`, one admin click per message.
 */
import { RpcError, tooManyRequests } from './rpc/core';

/** POST /api/inbox/{handle}; throws an RpcError carrying Lichess's reason. */
export async function sendLichessDm(token: string, handle: string, text: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`https://lichess.org/api/inbox/${encodeURIComponent(handle)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'PatternChess-winback/1.0',
      },
      body: new URLSearchParams({ text }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    throw new RpcError(502, 'lichess_unreachable', `Lichess didn't answer: ${(e as Error).message}`);
  }
  if (res.ok) return;
  const body = await res.text().catch(() => '');
  let reason = body.slice(0, 300);
  try {
    const j = JSON.parse(body) as { error?: unknown };
    if (typeof j.error === 'string') reason = j.error;
  } catch {
    // not JSON: keep the raw text
  }
  if (res.status === 429) throw tooManyRequests('Lichess is rate limiting messages. Wait a minute and try again.');
  if (res.status === 401 || res.status === 403) {
    throw new RpcError(502, 'lichess_auth', `Lichess rejected the token (${res.status}). It needs the msg:write scope.`);
  }
  throw new RpcError(502, 'lichess_refused', `Lichess refused the message (${res.status})${reason ? `: ${reason}` : ''}`);
}
