/**
 * Sign-up channel: where an account came from, judged from what was recorded
 * at its first visit. Pure, shared by the `admin.signupChannels` RPC and the
 * /analytics card (`SIGNUP_CHANNEL_LABEL` is the only label source).
 *
 * Order of evidence: an invite (`referred_by`) → UTM tags (`signup_source`,
 * "source/medium/campaign") → the first-visit referrer (`signup_referrer`,
 * recorded on any page since 2026-11-29) → the referrer of the account's
 * landing-page visit in `funnel_events` (older accounts) → unknown.
 */

export type SignupChannel =
  | 'invite'
  | 'events'
  | 'reddit'
  | 'search'
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'x'
  | 'facebook'
  | 'discord'
  | 'lichess'
  | 'chesscom'
  | 'email'
  | 'other'
  | 'unknown';

export const SIGNUP_CHANNEL_LABEL: Record<SignupChannel, string> = {
  invite: 'Invite link',
  events: 'events.patternchess.com',
  reddit: 'Reddit',
  search: 'Search',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  x: 'X / Twitter',
  facebook: 'Facebook',
  discord: 'Discord',
  lichess: 'Lichess',
  chesscom: 'Chess.com',
  email: 'Email',
  other: 'Other site',
  unknown: 'Unknown',
};

/** `admin.signupChannels` payload. */
export interface SignupChannelsReport {
  total: number;
  channels: Array<{ channel: SignupChannel; count: number }>;
  /** Hosts / UTM sources behind "Other site". */
  otherSites: Array<{ host: string; count: number }>;
  /** First page landed on, for accounts that recorded one (since 2026-11-29). */
  landingPaths: Array<{ path: string; count: number }>;
  withLandingPath: number;
}

export interface SignupEvidence {
  referredBy?: string | null;
  signupSource?: string | null;
  signupReferrer?: string | null;
  funnelReferrer?: string | null;
}

/** UTM `utm_source` values (lower-cased) → channel. */
const UTM_CHANNEL: Record<string, SignupChannel> = {
  events: 'events',
  reddit: 'reddit',
  google: 'search',
  search: 'search',
  instagram: 'instagram',
  ig: 'instagram',
  tiktok: 'tiktok',
  tt: 'tiktok',
  youtube: 'youtube',
  yt: 'youtube',
  x: 'x',
  twitter: 'x',
  facebook: 'facebook',
  fb: 'facebook',
  discord: 'discord',
  lichess: 'lichess',
  chesscom: 'chesscom',
  email: 'email',
  newsletter: 'email',
};

/** Host (or Android app id) patterns → channel; first match wins. */
const HOST_RULES: Array<[RegExp, SignupChannel]> = [
  [/(^|\.)events\.patternchess\.com$/, 'events'],
  [/(^|\.)reddit\.com$|^redd\.it$|^com\.reddit\./, 'reddit'],
  [/(^|\.)instagram\.com$|^com\.instagram\./, 'instagram'],
  [/(^|\.)tiktok\.com$|^com\.zhiliaoapp\.musically|^com\.ss\.android\.ugc/, 'tiktok'],
  [/(^|\.)youtube\.com$|^youtu\.be$|^com\.google\.android\.youtube/, 'youtube'],
  [/(^|\.)(twitter|x)\.com$|^t\.co$|^com\.twitter\./, 'x'],
  [/(^|\.)facebook\.com$|^fb\.me$|^com\.facebook\./, 'facebook'],
  [/(^|\.)discord(app)?\.com$|^com\.discord/, 'discord'],
  [/(^|\.)lichess\.org$/, 'lichess'],
  [/(^|\.)chess\.com$/, 'chesscom'],
  [/^mail\.google\.com$|^com\.google\.android\.gm$|(^|\.)outlook\.(live|office)\.com$|^mail\.yahoo\.com$|^com\.microsoft\.office\.outlook/, 'email'],
  [
    /(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox|(^|\.)bing\.com$|(^|\.)duckduckgo\.com$|(^|\.)search\.brave\.com$|(^|\.)ecosia\.org$|(^|\.)search\.yahoo\.com$|(^|\.)yandex\.[a-z]+$|(^|\.)startpage\.com$|(^|\.)kagi\.com$/,
    'search',
  ],
];

/**
 * Hosts that are never a channel: our own pages and the OAuth round-trip
 * (a visit straight back from Google/Lichess sign-in says nothing about how
 * the player found us).
 */
function isIgnoredReferrer(host: string, path: string): boolean {
  if (host === 'patternchess.com' || host.endsWith('.patternchess.com')) {
    return host !== 'events.patternchess.com';
  }
  if (host.endsWith('.pages.dev') || host === 'localhost' || host.startsWith('localhost:')) return true;
  if (host === 'accounts.google.com') return true;
  if (/(^|\.)lichess\.org$/.test(host) && path.startsWith('/oauth')) return true;
  if (host === 'checkout.stripe.com' || host === 'billing.stripe.com') return true;
  return false;
}

/** `https://www.reddit.com/r/chess/` → `{ host: 'reddit.com', path }`; `android-app://com.reddit.frontpage/` → host = the app id. */
export function referrerHost(referrer: string | null | undefined): { host: string; path: string } | null {
  if (!referrer) return null;
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)([^?#]*)/i.exec(referrer.trim());
  if (!m) return null;
  const host = m[1].toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  return { host, path: m[2] || '/' };
}

/** The channel a referrer points at, or null when it's absent or ours. */
export function channelFromReferrer(referrer: string | null | undefined): SignupChannel | null {
  const parsed = referrerHost(referrer);
  if (!parsed || isIgnoredReferrer(parsed.host, parsed.path)) return null;
  for (const [re, channel] of HOST_RULES) if (re.test(parsed.host)) return channel;
  return 'other';
}

/** The channel UTM tags point at ("source/medium/campaign"), or null without a source. */
export function channelFromUtm(signupSource: string | null | undefined): SignupChannel | null {
  const source = signupSource?.split('/')[0]?.trim().toLowerCase();
  if (!source) return null;
  return UTM_CHANNEL[source] ?? 'other';
}

export function signupChannel(e: SignupEvidence): SignupChannel {
  if (e.referredBy) return 'invite';
  return (
    channelFromUtm(e.signupSource) ??
    channelFromReferrer(e.signupReferrer) ??
    channelFromReferrer(e.funnelReferrer) ??
    'unknown'
  );
}

/** The host to show for an "Other site" sign-up (e.g. "chessforums.org"). */
export function otherSiteHost(e: SignupEvidence): string | null {
  for (const ref of [e.signupReferrer, e.funnelReferrer]) {
    if (channelFromReferrer(ref) === 'other') return referrerHost(ref)!.host;
  }
  const utm = e.signupSource?.split('/')[0]?.trim().toLowerCase();
  return utm && channelFromUtm(utm) === 'other' ? `utm: ${utm}` : null;
}
