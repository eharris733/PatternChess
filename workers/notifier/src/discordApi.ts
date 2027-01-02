// Talking to Discord: bot calls, channel webhooks and picture uploads. Errors
// name the call and never carry a token, a webhook URL or Discord's answer:
// they are logged and mailed.

export const DISCORD_API = 'https://discord.com/api/v10';
export const GUILD_ID = '1588379209284460738';
export const TIMEOUT_MS = 10_000;
export const GOLD = 0xb8862d;

export type Fetch = typeof fetch;
export const defaultFetch: Fetch = (input, init) => fetch(input, init);

export class DiscordError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
    what: string,
  ) {
    super(`Discord answered ${status}${code ? ` (${code})` : ''} to ${what}`);
  }
}

async function readReply<T>(res: Response, what: string): Promise<T | null> {
  const text = await res.text();
  if (!res.ok) {
    let code: number | null = null;
    try {
      code = (JSON.parse(text) as { code?: number }).code ?? null;
    } catch {
      /* not JSON */
    }
    throw new DiscordError(res.status, code, what);
  }
  return text ? (JSON.parse(text) as T) : null;
}

/** One API call with an Authorization header. */
export async function call<T>(f: Fetch, what: string, path: string, auth: string, init: { method?: string; json?: unknown } = {}): Promise<T | null> {
  const res = await f(`${DISCORD_API}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: auth,
      'User-Agent': 'DiscordBot (https://patternchess.com, 1.0)',
      ...(init.json === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: init.json === undefined ? undefined : JSON.stringify(init.json),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return readReply<T>(res, what);
}

/** Sends (or edits) a message at a secret webhook URL, with an optional PNG shown as `attachment://knight.png`. */
export async function sendMessage<T>(f: Fetch, what: string, url: string, method: 'POST' | 'PATCH', message: object, png?: Uint8Array): Promise<T | null> {
  let body: BodyInit = JSON.stringify(message);
  const headers: Record<string, string> = {};
  if (png) {
    const form = new FormData();
    form.set('payload_json', body);
    form.set('files[0]', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'knight.png');
    body = form;
  } else headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await f(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new Error(`no answer from Discord to ${what} (${err instanceof Error ? err.name : 'error'})`);
  }
  return readReply<T>(res, what);
}

/** Discord refused the message outright, so it certainly wasn't posted. */
export const wasRefused = (err: unknown): boolean => err instanceof DiscordError && err.status < 500;

/** Player names as plain text: no bold, links or pings. */
export const plain = (s: string): string => s.replace(/[\\*_~`|>[\]()#@<:-]/g, '\\$&');

export const count = (n: number): string => n.toLocaleString('en-US');
