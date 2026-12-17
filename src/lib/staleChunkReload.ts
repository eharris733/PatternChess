// After a deploy, a tab still running the previous build asks for hashed
// route chunks (assets/OpeningsRoute-<hash>.js) that no longer exist. The SPA
// fallback answers with index.html, so the dynamic import fails with a MIME
// error and the route crashes into the ErrorBoundary. Reloading once picks up
// the new build. A short window in sessionStorage stops a reload loop when the
// chunk is genuinely broken — then the normal error card shows.

const RELOAD_KEY = 'pc:stale-chunk-reload-at';
const LOOP_WINDOW_MS = 30_000;

let reloading = false;

export function isChunkLoadError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
      err.message,
    )
  );
}

/** True while a reload for a stale chunk is underway. */
export function isReloadingForStaleChunk(): boolean {
  return reloading;
}

/** Same-origin script/style URLs named in a chunk-load error message. */
export function chunkUrlsIn(message: string, origin: string): string[] {
  const urls = new Set<string>();
  for (const m of message.matchAll(/(https?:\/\/[^\s'"()]+|\/[^\s'"()]+)\.(?:js|css)\b/g)) {
    try {
      const u = new URL(m[0], origin);
      if (u.origin === origin) urls.add(u.href);
    } catch {
      // not a URL
    }
  }
  return [...urls];
}

/**
 * A deploy race can leave the browser holding index.html under a chunk's URL;
 * a plain reload would read it straight back from the HTTP cache. Re-fetch
 * those URLs past the cache first (that overwrites the entries), then reload.
 */
async function refreshCached(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
  const fetches = Promise.allSettled(urls.map((u) => fetch(u, { cache: 'reload' }))).then(() => undefined);
  await Promise.race([fetches, timeout]);
}

/**
 * Reload to fetch the new build, unless we already did so moments ago.
 * Returns whether a reload was started (or is already underway).
 */
export function reloadForStaleChunk(error?: unknown): boolean {
  if (reloading) return true;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < LOOP_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // No storage: can't guard against a loop, so don't auto-reload.
    return false;
  }
  reloading = true;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  void refreshCached(chunkUrlsIn(message, window.location.origin)).finally(() => window.location.reload());
  return true;
}

let quietImports = 0;

/**
 * Run a background import (route prefetch, routePrefetch.ts) without the
 * stale-chunk reload: a prefetch must never reload the page mid-drill. If the
 * chunk is stale, the real navigation later fails the same way and reloads.
 */
export async function quietImport<T>(load: () => Promise<T>): Promise<T | null> {
  quietImports += 1;
  try {
    return await load();
  } catch {
    return null;
  } finally {
    quietImports -= 1;
  }
}

/** Vite fires this when a dynamic import or its preloads fail. */
export function installStaleChunkReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (quietImports > 0) {
      event.preventDefault();
      return;
    }
    reloadForStaleChunk((event as Event & { payload?: unknown }).payload);
  });
}
