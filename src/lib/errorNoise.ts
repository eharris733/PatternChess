/**
 * Exceptions that aren't ours, dropped before they reach PostHog error tracking
 * (`before_send` in `analytics.ts`; 2026-12-07 triage):
 *
 * - "Script error." with no stack: an opaque error from a cross-origin script.
 *   The browser hides everything about it, so there is nothing to act on.
 * - Every stack frame in the page document itself (not a `.js` file): our
 *   `index.html` and prerendered pages carry no inline executable script, so
 *   such frames belong to code the browser injects into the page (Safari's
 *   JSON-LD reader, Chrome for iOS helpers, translators), which WebKit reports
 *   under the page URL.
 *
 * Pure so it can be unit tested; never throws.
 */

interface Frame {
  filename?: unknown;
}

interface ExceptionEntry {
  value?: unknown;
  stacktrace?: { frames?: Frame[] } | null;
}

export interface ExceptionLike {
  event?: string;
  properties?: Record<string, unknown> | null;
}

function httpUrl(url: string): URL | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

/**
 * True when a frame points at an HTML page of this site rather than a script
 * file: the page itself, or another same-origin route (a client-side
 * navigation can leave the frame on the URL the page loaded with). Routes have
 * no extension; our scripts always do (`/s/<build>/*.js`, `/stockfish/*.js`).
 */
function isDocumentFrame(filename: string, page: URL): boolean {
  const u = httpUrl(filename);
  if (!u || u.origin !== page.origin) return false;
  if (u.pathname === page.pathname) return true;
  const last = u.pathname.split('/').pop() ?? '';
  return !last.includes('.');
}

export function isBrowserNoiseException(event: ExceptionLike | null | undefined): boolean {
  try {
    if (!event || event.event !== '$exception') return false;
    const props = event.properties ?? {};
    const list = props.$exception_list as ExceptionEntry[] | undefined;
    if (!Array.isArray(list) || list.length === 0) return false;
    const page = typeof props.$current_url === 'string' ? httpUrl(props.$current_url) : null;

    return list.every((ex) => {
      const frames = (ex?.stacktrace?.frames ?? []).filter(
        (f): f is { filename: string } => typeof f?.filename === 'string' && f.filename !== '',
      );
      if (frames.length === 0) {
        return typeof ex?.value === 'string' && /^Script error\.?$/i.test(ex.value.trim());
      }
      return page !== null && frames.every((f) => isDocumentFrame(f.filename, page));
    });
  } catch {
    return false;
  }
}
