/**
 * Same-origin proxy for PostHog (src/lib/analytics.ts, `VITE_POSTHOG_HOST=/pcs`).
 *
 * Ad blockers ship EasyPrivacy, which blocks PostHog by path on any site:
 * `/i/v0/e/*` (the event endpoint), `/ingest/i/v0/*`, `/ingest/array/*\/config.js`,
 * `/s/flags/…`, `/posthog-recorder.js` (2026-11-30: a blocker user's whole first
 * session was lost to `ERR_BLOCKED_BY_CLIENT`). posthog-js takes the event
 * endpoint, the replay endpoint and the recorder script name from PostHog's
 * remote config, so this proxy renames all three on the way out and maps them
 * back on the way in:
 *
 *   /pcs/ev/…                         → us.i.posthog.com/i/v0/e/…     (events)
 *   /pcs/sr/…                         → us.i.posthog.com/s/…          (replay)
 *   /pcs/static/<v>/pc-rec.js         → us-assets…/static/<v>/posthog-recorder.js
 *   /pcs/static/…                     → us-assets.i.posthog.com/static/…
 *   /pcs/…                            → us.i.posthog.com/…            (flags, config)
 *
 * Remote-config responses (`/array/<token>/config[.js]`, `/flags/`) get the
 * three names rewritten. `/ingest/…` (the first prefix, blocked) still works for
 * pages loaded from an older bundle. Same origin also keeps COEP `require-corp`
 * happy; cookies never go upstream or come back.
 */

export const PROXY_PREFIXES = ['/pcs', '/ingest'] as const;

const API_HOST = 'us.i.posthog.com';
const ASSETS_HOST = 'us-assets.i.posthog.com';

/** Neutral names the client sees ↔ PostHog's real ones. */
export const EVENT_PATH = { client: '/ev/', upstream: '/i/v0/e/' } as const;
export const REPLAY_PATH = { client: '/sr/', upstream: '/s/' } as const;
export const RECORDER_SCRIPT = { client: 'pc-rec', upstream: 'posthog-recorder' } as const;

// Function responses don't get public/_headers: keep the page isolated.
const ISOLATION_HEADERS: Record<string, string> = {
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function stripPrefix(pathname: string): string {
  for (const p of PROXY_PREFIXES) {
    if (pathname === p || pathname.startsWith(`${p}/`)) return pathname.slice(p.length) || '/';
  }
  return pathname;
}

/** Upstream URL for a proxied request. Exported for tests. */
export function proxyTarget(url: URL): URL {
  let rest = stripPrefix(url.pathname);
  if (rest.startsWith(EVENT_PATH.client)) rest = EVENT_PATH.upstream + rest.slice(EVENT_PATH.client.length);
  else if (rest.startsWith(REPLAY_PATH.client)) rest = REPLAY_PATH.upstream + rest.slice(REPLAY_PATH.client.length);
  rest = rest.replace(
    new RegExp(`^(/static/(?:[^/]+/)?)${RECORDER_SCRIPT.client}\\.js`),
    `$1${RECORDER_SCRIPT.upstream}.js`,
  );
  const host = rest.startsWith('/static/') ? ASSETS_HOST : API_HOST;
  return new URL(`https://${host}${rest}${url.search}`);
}

/** Responses that carry PostHog's remote config (JSON or the config.js script). */
export function carriesRemoteConfig(upstreamPath: string): boolean {
  return /^\/array\/[^/]+\/config/.test(upstreamPath) || upstreamPath.startsWith('/flags');
}

/** Point the SDK at the neutral names. Plain string swaps, so JSON and config.js both work. */
export function rewriteRemoteConfig(body: string): string {
  return body
    .split(`"endpoint":"${EVENT_PATH.upstream}"`)
    .join(`"endpoint":"${EVENT_PATH.client}"`)
    .split(`"endpoint":"${REPLAY_PATH.upstream}"`)
    .join(`"endpoint":"${REPLAY_PATH.client}"`)
    .split(`"script":"${RECORDER_SCRIPT.upstream}"`)
    .join(`"script":"${RECORDER_SCRIPT.client}"`);
}

export const onPosthogProxy: PagesFunction = async ({ request }) => {
  const target = proxyTarget(new URL(request.url));

  const headers = new Headers(request.headers);
  headers.delete('cookie');
  headers.delete('host');
  headers.set('host', target.host);
  // PostHog reads the client IP for GeoIP; pass Cloudflare's.
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstream = await fetch(target.toString(), {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'follow',
  });

  const out = new Headers(upstream.headers);
  out.delete('set-cookie');
  for (const [k, v] of Object.entries(ISOLATION_HEADERS)) out.set(k, v);

  if (upstream.ok && carriesRemoteConfig(target.pathname)) {
    // fetch() already decoded the body: drop the stale encoding/length.
    out.delete('content-encoding');
    out.delete('content-length');
    return new Response(rewriteRemoteConfig(await upstream.text()), { status: upstream.status, headers: out });
  }
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
};
