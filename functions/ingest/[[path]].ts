/**
 * Same-origin proxy for PostHog (src/lib/analytics.ts, `api_host: '/ingest'`).
 *
 * /ingest/static/*  → https://us-assets.i.posthog.com/static/*  (the recorder script)
 * /ingest/*         → https://us.i.posthog.com/*                (events, flags, replay)
 *
 * Same origin keeps COEP `require-corp` happy (a cross-origin recorder script
 * without CORP would be blocked and break session replay) and keeps ad
 * blockers from dropping events. Cookies never go upstream or come back.
 */

const API_HOST = 'us.i.posthog.com';
const ASSETS_HOST = 'us-assets.i.posthog.com';

// Function responses don't get public/_headers — keep the page isolated.
const ISOLATION_HEADERS: Record<string, string> = {
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Upstream URL for an /ingest request. Exported for tests. */
export function ingestTarget(url: URL): URL {
  const rest = url.pathname.replace(/^\/ingest/, '') || '/';
  const host = rest.startsWith('/static/') ? ASSETS_HOST : API_HOST;
  return new URL(`https://${host}${rest}${url.search}`);
}

export const onRequest: PagesFunction = async ({ request }) => {
  const target = ingestTarget(new URL(request.url));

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
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
};
