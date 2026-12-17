import { useEffect, useRef } from 'react';
import { captureEvent } from '../lib/analytics';

let firstPageReported = false;

/**
 * `page_content_ready` once per page visit: the moment real content (not a
 * skeleton) is on screen (onboarding overhaul, item 9: PostHog's paint
 * timing counted the grey skeleton). `ms` is from the page mounting;
 * `ms_since_load` is set on the first page of a page load only, measured from
 * navigation start. `from_cache` says the content came from the saved copy.
 */
export function useContentReady(page: string, ready: boolean, fromCache = false): void {
  const mountedAt = useRef(typeof performance !== 'undefined' ? performance.now() : Date.now());
  const sent = useRef(false);
  useEffect(() => {
    if (!ready || sent.current) return;
    sent.current = true;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const first = !firstPageReported;
    firstPageReported = true;
    captureEvent('page_content_ready', {
      page,
      ms: Math.round(now - mountedAt.current),
      ms_since_load: first ? Math.round(now) : null,
      from_cache: fromCache,
    });
  }, [page, ready, fromCache]);
}
