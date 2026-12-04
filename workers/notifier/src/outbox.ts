// Pure pieces of the notifier: turning an outbox / candidate row (store.ts,
// decided by rules/) into template data and links, and the test-mode
// recipient gate. No I/O here, so it is unit-tested directly.

import { EVENTS_SITE, regionEventsUrl, regionName, type NearbyEvent } from './events';
import { boardImageUrl } from './board/url';
import { boardSecret, trackedUrl, withParam } from './links';
import { MOTIF_LABEL } from './motifLabels';
import type { ReportNumbers } from './facts/report';
import { EMAIL_KINDS, type ContentFields, type EmailData, type DirectEmailKind, type EmailKind, type EmailLinks, type LinkKey, type Locale } from './templates/types';

export { EMAIL_KINDS };

export interface OutboxData extends Partial<ContentFields> {
  firstName: string | null;
  streak: number;
  streakFreezes: number;
  /** YYYY-MM-DD in the player's timezone, or null if they never trained. */
  lastDrillLocalDate: string | null;
  localToday: string;
  /** Local ISO day of week, 1 = Monday … 7 = Sunday. */
  localDow: number;
  /** profiles.locale, 'en' when unset. */
  locale: Locale;
  /** `<userId>|<localToday>` (copy/variants.ts). */
  variantSeed: string;
  /** email_sends.variant of this player's previous email of the kind being rendered. */
  lastVariant?: string | null;
  dueNow: number;
  liveTotal: number;
  positionsGoal: number;
  gamesGoal: number;
  freshBlunders: number;
  communityElo: number;
  report?: ReportNumbers;
  /** Saved region for "Events near you" (weekly_report only; rules eventsRegionFor, events.ts RegionKey). */
  eventsRegion?: string | null;
  /** Its listing, fetched at send time; null = the events API was unavailable. */
  events?: NearbyEvent[] | null;
}

export interface OutboxRow {
  user_id: string;
  kind: EmailKind | null;
  to_email: string | null;
  unsub_token: string;
  /** Once-only key from the rule (email_sends.dedupe_key); null = repeatable. */
  dedupe_key: string | null;
  /** Rule metadata, logged to email_sends.meta. */
  meta: Record<string, unknown> | null;
  data: OutboxData;
}

function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * Which of the last 7 local days (oldest first, today last) fall inside the
 * current streak. The streak is the run of days ending at the last training
 * day, so this matches the streak count shown next to it (a day covered by a
 * streak freeze shows as kept, the same as in the app).
 */
export function lastSevenDays(lastDrill: string | null, streak: number, today: string): boolean[] {
  const t = dayNumber(today);
  if (!lastDrill || streak <= 0) return Array(7).fill(false);
  const end = dayNumber(lastDrill);
  const start = end - streak + 1;
  return Array.from({ length: 7 }, (_, i) => {
    const day = t - 6 + i;
    return day >= start && day <= end;
  });
}

const CONTENT_KEYS: ReadonlyArray<keyof ContentFields> = [
  'featured',
  'plan',
  'reportDelta',
  'recent',
  'streakFacts',
  'winback',
  'milestone',
  'lesson',
  'note',
];

export function toEmailData(d: OutboxData): EmailData {
  const report = d.report
    ? {
        ...d.report,
        solved: Number(d.report.solved) || 0,
        attempted: Number(d.report.attempted) || 0,
        minutes: Number(d.report.minutes) || 0,
        topMotif: d.report.topMotif ? (MOTIF_LABEL[d.report.topMotif] ?? null) : null,
      }
    : undefined;
  const out: EmailData = {
    firstName: d.firstName,
    streak: d.streak,
    streakFreezes: d.streakFreezes,
    last7: lastSevenDays(d.lastDrillLocalDate, d.streak, d.localToday),
    dueNow: d.dueNow,
    positionsGoal: d.positionsGoal,
    gamesGoal: d.gamesGoal,
    freshBlunders: d.freshBlunders,
    communityElo: d.communityElo,
    report,
    nearbyEvents:
      d.eventsRegion && regionName(d.eventsRegion) && d.events?.length
        ? {
            stateName: regionName(d.eventsRegion) as string,
            items: d.events,
            seeAllUrl: regionEventsUrl(EVENTS_SITE, d.eventsRegion),
          }
        : undefined,
    locale: d.locale ?? 'en',
    localDow: d.localDow,
    variantSeed: d.variantSeed,
    lastVariant: d.lastVariant ?? null,
  };
  for (const k of CONTENT_KEYS) if (d[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = d[k];
  return out;
}

export interface LinkBases {
  /** The app, e.g. https://patternchess.com */
  app: string;
  /** This Worker's public origin, e.g. https://email.patternchess.com */
  email: string;
  /** Signs board image URLs (links.ts boardSecret); omitted = the dev secret (tests, local previews). */
  boardSecret?: string;
}

/** Click tracking for one send (links.ts): its email_sends id and the signing secret. */
export interface LinkTracking {
  sendId: number;
  secret: string;
}

/** An app path with the campaign utm params (utm_content = the link key). */
export function utmPath(kind: EmailKind | DirectEmailKind, key: LinkKey, path: string): string {
  let p = withParam(path, 'utm_source', 'email');
  p = withParam(p, 'utm_medium', 'email');
  p = withParam(p, 'utm_campaign', kind);
  return withParam(p, 'utm_content', key);
}

/**
 * The links an email can use. With `track`, app links go through the
 * Worker's signed /r/ redirect (links.ts); without (previews, dry runs,
 * samples), they point straight at the app.
 */
export function buildLinks(
  bases: LinkBases,
  kind: EmailKind | DirectEmailKind,
  unsubToken: string,
  confirmToken?: string,
  track?: LinkTracking,
): EmailLinks {
  const app = (key: LinkKey, path: string): string => {
    const p = utmPath(kind, key, path);
    return track ? trackedUrl(bases.email, track.secret, track.sendId, key, p) : `${bases.app}${p}`;
  };
  return {
    train: app('train', '/training'),
    dashboard: app('dashboard', '/dashboard'),
    settings: `${bases.email}/settings?t=${unsubToken}`,
    unsubscribe: `${bases.email}/unsubscribe?t=${unsubToken}`,
    confirm: confirmToken ? `${bases.email}/confirm?c=${confirmToken}` : undefined,
    app,
    email: bases.email,
    board: (fen, opts) => boardImageUrl(bases.email, fen, opts, bases.boardSecret ?? boardSecret({})),
    sendId: track?.sendId ?? null,
  };
}

/** RFC 8058 one-click unsubscribe headers. */
export function unsubscribeHeaders(links: EmailLinks): Record<string, string> {
  return {
    'List-Unsubscribe': `<${links.unsubscribe}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export function parseRecipients(list: string | undefined): Set<string> {
  return new Set(
    (list ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Until SEND_MODE is "live", only addresses in TEST_RECIPIENTS get mail; every
 * other outbox row is reported as skipped and nothing is logged for it, so the
 * real send happens normally once live mode is switched on.
 */
export function mayReceive(mode: string | undefined, allow: Set<string>, to: string): boolean {
  return mode === 'live' || allow.has(to.toLowerCase());
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(s: string | null | undefined): s is string {
  return !!s && UUID.test(s);
}
