/**
 * YouTube frames vs cross-origin isolation.
 *
 * The app is served with COEP `require-corp` (multi-threaded Stockfish), which
 * blocks a third-party frame unless the browser supports Chrome's
 * `credentialless` iframes. Safari (every iPhone browser) and Firefox don't, so
 * pages that embed a creator's video are served without COEP: course days and
 * the /c/* demos (public/_headers, mirrored in vite.config.ts/.js). Only a full
 * page load picks up those headers, so a client-side visit from an isolated page
 * reloads once (`reloadForVideoFrames`).
 */

/** Paths served without COEP. Keep in step with public/_headers and vite.config.ts/.js. */
export function isVideoFramePath(pathname: string): boolean {
  return /^\/courses\/[^/]+/.test(pathname) || /^\/c\//.test(pathname);
}

/** True when this document can't show a YouTube frame: isolated, without credentialless iframes. */
export function videoFramesBlocked(
  env: { isolated?: boolean; credentialless?: boolean } = {
    isolated: typeof crossOriginIsolated === 'boolean' ? crossOriginIsolated : false,
    credentialless: typeof HTMLIFrameElement !== 'undefined' && 'credentialless' in HTMLIFrameElement.prototype,
  },
): boolean {
  return Boolean(env.isolated) && !env.credentialless;
}

const RELOAD_KEY = 'pc:video-frame-reload';
const RELOAD_GUARD_MS = 30_000;

/**
 * Reload this page once so it arrives without COEP and the video can load.
 * Returns true when a reload started. Never loops: a second attempt for the same
 * path within 30 s (headers not dropped, e.g. a misconfigured host) is skipped.
 */
export function reloadForVideoFrames({
  blocked = videoFramesBlocked(),
  location = window.location,
  storage = window.sessionStorage,
  now = Date.now(),
}: {
  blocked?: boolean;
  location?: Pick<Location, 'pathname' | 'reload'>;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: number;
} = {}): boolean {
  if (!blocked || !isVideoFramePath(location.pathname)) return false;
  try {
    const last = JSON.parse(storage.getItem(RELOAD_KEY) ?? 'null') as { path: string; at: number } | null;
    if (last && last.path === location.pathname && now - last.at < RELOAD_GUARD_MS) return false;
    storage.setItem(RELOAD_KEY, JSON.stringify({ path: location.pathname, at: now }));
  } catch {
    return false;
  }
  location.reload();
  return true;
}
