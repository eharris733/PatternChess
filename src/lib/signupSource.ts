/**
 * First-touch sign-up attribution, recorded on whatever page a visitor first
 * lands on (the landing page, /watch, /moments, a shared puzzle, …):
 *
 * - UTM tags (`utm_source/utm_medium/utm_campaign`, e.g. the links from
 *   events.patternchess.com) → `profiles.signup_source`
 * - the external referrer, without its query string → `signup_referrer`
 * - the landing path → `signup_landing_path`
 *
 * `main.tsx` captures at boot (the OAuth round-trip drops the query string and
 * the referrer, same as `?ref=`); AuthProvider claims it once after sign-in
 * (`profile.claimSignupSource` — only accounts under 7 days old, each field
 * only while empty). UTM tags on a later visit still fill an empty source.
 * Channels are judged from these by `signupChannel` (`src/lib/signupChannel.ts`).
 */
const SOURCE_KEY = 'pc:signup-source';
const TOUCH_KEY = 'pc:first-touch';
/** Set once a touch was handed to the server, so signed-in page loads stop capturing. */
const DONE_KEY = 'pc:first-touch-done';
const PART_RE = /^[a-z0-9_-]{1,40}$/i;
const MAX_REFERRER = 200;
const MAX_PATH = 120;

export interface SignupTouch {
  source: string | null;
  referrer: string | null;
  landingPath: string | null;
}

/** The referrer as `scheme://host/path`, or null when absent or one of our own pages. */
export function externalReferrer(referrer: string, ownHost: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]+)([^?#]*)/i.exec(referrer.trim());
  if (!m) return null;
  if (m[2].toLowerCase() === ownHost.toLowerCase()) return null;
  return `${m[1]}${m[2]}${m[3]}`.slice(0, MAX_REFERRER);
}

/** `utm_source/utm_medium/utm_campaign` from a query string, or null without a valid source. */
export function utmSource(search: string): string | null {
  const params = new URLSearchParams(search);
  const source = params.get('utm_source');
  if (!source || !PART_RE.test(source)) return null;
  return [source, params.get('utm_medium'), params.get('utm_campaign')]
    .map((p) => (p && PART_RE.test(p) ? p.toLowerCase() : ''))
    .join('/');
}

/** Store this visit's UTM tags, referrer and path — first touch wins. */
export function captureSignupSourceFromUrl(): void {
  try {
    if (!localStorage.getItem(SOURCE_KEY)) {
      const source = utmSource(window.location.search);
      if (source) localStorage.setItem(SOURCE_KEY, source);
    }
    if (localStorage.getItem(DONE_KEY) || localStorage.getItem(TOUCH_KEY)) return;
    const touch = {
      referrer: externalReferrer(document.referrer || '', window.location.host),
      landingPath: window.location.pathname.slice(0, MAX_PATH) || '/',
    };
    localStorage.setItem(TOUCH_KEY, JSON.stringify(touch));
  } catch {
    // storage blocked — the sign-up just isn't attributed
  }
}

/** The stored touch, removed so it's only ever claimed once (null when there's nothing). */
export function takeStoredSignupTouch(): SignupTouch | null {
  try {
    const source = localStorage.getItem(SOURCE_KEY);
    const raw = localStorage.getItem(TOUCH_KEY);
    localStorage.removeItem(SOURCE_KEY);
    localStorage.removeItem(TOUCH_KEY);
    if (raw) localStorage.setItem(DONE_KEY, '1');
    let referrer: string | null = null;
    let landingPath: string | null = null;
    if (raw) {
      const parsed = JSON.parse(raw) as { referrer?: unknown; landingPath?: unknown };
      if (typeof parsed.referrer === 'string') referrer = parsed.referrer;
      if (typeof parsed.landingPath === 'string') landingPath = parsed.landingPath;
    }
    if (!source && !referrer && !landingPath) return null;
    return { source, referrer, landingPath };
  } catch {
    return null;
  }
}
