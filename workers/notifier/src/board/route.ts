// GET /board/v1/<sig>/<ranks>-<w|b>[-<uci>].png (board/url.ts): a position
// as a PNG (board/render.ts: pure TS, no canvas in Workers). The URL is the
// whole input, so the response is immutable: one year in browsers and mail
// proxies, plus Cloudflare's edge cache (caches.default) so each board is
// drawn once per data centre. Anything that doesn't decode, or whose
// signature isn't ours (links.ts boardSecret), is a no-store 404 before any
// cache lookup or rendering.

import { renderBoardPng } from './render';
import { decodeBoardPath } from './url';

export const BOARD_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export async function handleBoardImage(_req: Request, url: URL, secret: string): Promise<Response> {
  const decoded = decodeBoardPath(url.pathname, secret);
  if (!decoded) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

  // Cache key without the query string (mail proxies may append their own).
  const key = new Request(`${url.origin}${url.pathname}`, { method: 'GET' });
  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const hit = cache ? await cache.match(key).catch(() => undefined) : undefined;
  if (hit) return hit;

  const png = await renderBoardPng(decoded.board, { orientation: decoded.orientation, highlight: decoded.highlight });
  const res = new Response(png, {
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(png.length),
      'Cache-Control': BOARD_CACHE_CONTROL,
      'Access-Control-Allow-Origin': '*',
    },
  });
  if (cache) await cache.put(key, res.clone()).catch(() => undefined);
  return res;
}
