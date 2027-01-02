/**
 * Product analytics (PostHog, US cloud project 779455; 2026-11-30). The only
 * module that touches posthog-js: it loads as its own lazy chunk once the
 * browser is idle, so public pages never wait on it. Every call before it
 * loads is queued and replayed in order; nothing here ever throws into the app.
 *
 * Off unless both `VITE_POSTHOG_PROJECT_TOKEN` and `VITE_POSTHOG_HOST` are set
 * (the committed `.env.production` has them; dev is off unless `.env.local`
 * adds them) and never under automation (`navigator.webdriver`: Playwright
 * e2e, the prerender step), so tests and builds send nothing.
 *
 * `VITE_POSTHOG_HOST` is where events go: `/pcs` (production) is the
 * same-origin proxy (`functions/_shared/posthogProxy.ts`; Vite dev proxy too),
 * which also renames the paths EasyPrivacy blocks on every site (`/i/v0/e/`,
 * `/posthog-recorder.js`, `/ingest/…`) by rewriting PostHog's remote config, so
 * ad blockers don't drop events. `https://us.i.posthog.com` works directly too
 * (COEP `require-corp` holds: scripts load `crossorigin="anonymous"` from a host
 * with `ACAO: *`), but blockers drop it.
 *
 * Identity is the better-auth user id only (never email or name). Session
 * replay masks every input and records signed-out visitors and accounts
 * younger than `REPLAY_MAX_ACCOUNT_DAYS` (day-one scrutiny); established
 * players and admins aren't recorded (admin pages show other players).
 */

import { isBrowserNoiseException, type ExceptionLike } from './errorNoise';
import { onSessionEnd } from './sessionEnd';

/** The typed day-1 events (names `object_verb`, snake_case props; matched by the D1 backfill). */
export type AnalyticsEvent =
  | 'onboarding_step_viewed'
  | 'onboarding_answered'
  | 'showcase_shown'
  | 'drill_started'
  | 'drill_completed'
  | 'training_session_completed'
  | 'daily_cap_hit'
  | 'keep_playing_clicked'
  | 'other_ways_opened'
  | 'position_snoozed'
  | 'daily_goal_updated'
  | 'plan_changed'
  | 'onboarding_connection_completed'
  | 'pgn_import_completed'
  | 'supporter_checkout_started'
  | 'supporter_page_opened'
  // Baron paywall seen outside a daily limit (2026-12-29; a limit logs daily_cap_hit): { surface, band }.
  | 'paywall_viewed'
  // Gold (2026-12-29): every payout { reason, amount, baron }, and each new knight rank { rank, name }.
  | 'gold_earned'
  | 'rank_up'
  // A new Renown star past the top rank (src/lib/ranks.ts): { rank, renown, name }.
  | 'renown_up'
  // The knight's journey (2026-12-29): { map, square, prize, cost, crown } / { item, slot, rarity } / { item, level, hammer } / { gold } / { map, square } / { step, skipped }.
  | 'square_claimed'
  | 'item_equipped'
  | 'item_upgraded'
  // { slot, hidden }: a worn item shown or hidden on the knight's picture (it keeps its perk).
  | 'item_hidden'
  | 'rent_collected'
  | 'crown_square_viewed'
  | 'journey_intro_step'
  | 'dash_tour_step'
  | 'achievement_collected'
  | 'course_day_completed'
  | 'course_subscribe_clicked'
  | 'app_opened'
  // Retention KPIs (2026-12-21): the other things a player can do on day 0.
  | 'daily_plan_completed'
  | 'endgame_playout_finished'
  | 'bot_game_finished'
  | 'game_review_completed'
  // Landing funnel, mirrored live from funnelService (same names as the D1 backfill).
  | 'landing_viewed'
  | 'demo_submitted'
  | 'landing_cta_clicked'
  | 'lead_returned'
  // Guest onboarding (2026-12-03): username → training → wall → account.
  | 'guest_started'
  | 'guest_first_position_ready'
  | 'signup_wall_shown'
  | 'signup_wall_clicked'
  | 'guest_linked'
  | 'user_signed_up'
  // A/B tests (src/lib/experiments.ts): { experiment, variant, source } once per player and test.
  | 'experiment_exposed';

export type Props = Record<string, unknown>;

export const REPLAY_MAX_ACCOUNT_DAYS = 14;
const DAY_MS = 86_400_000;
/** Calls kept while the SDK loads, oldest first; the rest are dropped. */
const MAX_QUEUE = 200;

/** The slice of the posthog-js client this module uses. */
export interface AnalyticsClient {
  capture(event: string, props?: Props): void;
  captureException(error: unknown, props?: Props): void;
  identify(id: string, props?: Props): void;
  get_distinct_id(): string;
  get_property(key: string): unknown;
  getFeatureFlag(key: string): unknown;
  setPersonProperties(props: Props): void;
  startSessionRecording(): void;
  stopSessionRecording(): void;
  reset(): void;
}

export interface AnalyticsUser {
  id: string;
  provider: string;
  isAdmin: boolean;
  /** Account creation (ISO), for the replay window and `created_at`. */
  createdAt: string | null;
}

/** Replay an account only while it is younger than REPLAY_MAX_ACCOUNT_DAYS (unknown age: no). */
export function shouldRecordReplay(createdAt: string | null, now: Date = new Date()): boolean {
  if (!createdAt) return false;
  const t = Date.parse(createdAt);
  if (Number.isNaN(t)) return false;
  return now.getTime() - t < REPLAY_MAX_ACCOUNT_DAYS * DAY_MS;
}

/** Whole days since sign-up (0 on the first day), null when unknown. */
export function daysSince(createdAt: string | null, now: Date = new Date()): number | null {
  if (!createdAt) return null;
  const t = Date.parse(createdAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / DAY_MS));
}

type Call = (c: AnalyticsClient) => void;

/** posthog-js persists `$user_state` ('anonymous' | 'identified') with the distinct id. */
function identifiedElsewhere(c: AnalyticsClient): boolean {
  return c.get_property('$user_state') === 'identified';
}

/**
 * The analytics state machine, separate from the SDK so it can be tested with
 * a fake loader: calls made before the client loads are queued and replayed in
 * order; a failed load turns everything into a no-op.
 */
export function createAnalytics(opts: {
  loader: () => Promise<AnalyticsClient>;
  /** False = inert (no token / automation): every call is a no-op. */
  enabled: boolean;
  now?: () => Date;
}) {
  let client: AnalyticsClient | null = null;
  let loading: Promise<void> | null = null;
  let enabled = opts.enabled;
  let queue: Call[] = [];
  let identifiedId: string | null = null;
  const now = opts.now ?? (() => new Date());

  const run = (call: Call) => {
    if (!enabled) return;
    if (client) {
      try {
        call(client);
      } catch (err) {
        console.warn('[analytics]', err);
      }
    } else if (queue.length < MAX_QUEUE) {
      queue.push(call);
    }
  };

  return {
    load(): Promise<void> {
      if (!enabled) return Promise.resolve();
      if (!loading) {
        loading = opts
          .loader()
          .then((c) => {
            client = c;
            const pending = queue;
            queue = [];
            pending.forEach(run);
          })
          .catch((err) => {
            enabled = false;
            queue = [];
            console.warn('[analytics] failed to load', err);
          });
      }
      return loading;
    },
    /** Tie this browser to the signed-in account, once per account. */
    identify(u: AnalyticsUser) {
      if (!enabled || identifiedId === u.id) return;
      identifiedId = u.id;
      const replay = !u.isAdmin && shouldRecordReplay(u.createdAt, now());
      run((c) => {
        // posthog-js keeps the identity across reloads and silently re-labels
        // a still-identified browser with the next id (no $identify, no merge):
        // start a fresh person first when another account was left signed in.
        if (identifiedElsewhere(c) && c.get_distinct_id() !== u.id) c.reset();
        c.identify(u.id, { auth_provider: u.provider, is_admin: u.isAdmin, created_at: u.createdAt });
        if (replay) c.startSessionRecording();
        else c.stopSessionRecording();
      });
    },
    capture(event: string, props?: Props) {
      run((c) => c.capture(event, props));
    },
    captureException(error: unknown, props?: Props) {
      run((c) => c.captureException(error, props));
    },
    setPersonProps(props: Props) {
      run((c) => c.setPersonProperties(props));
    },
    /** A feature flag's value once PostHog has loaded (undefined before, when off, or unknown). */
    flag(key: string): unknown {
      if (!enabled || !client) return undefined;
      try {
        return client.getFeatureFlag(key);
      } catch {
        return undefined;
      }
    },
    /** Sign-out or account switch: a fresh anonymous person, so accounts never merge. */
    reset() {
      if (!identifiedId) return;
      identifiedId = null;
      run((c) => c.reset());
    },
    /**
     * The session loaded and nobody is signed in: drop an identity a previous
     * page left behind (sign-out reloads before the in-page reset can run), so
     * signed-out pages never count as the last account.
     */
    signedOut() {
      identifiedId = null;
      run((c) => {
        if (identifiedElsewhere(c)) c.reset();
      });
    },
    /** For tests. */
    get queued() {
      return queue.length;
    },
  };
}

const TOKEN = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN as string | undefined;
const HOST = import.meta.env.VITE_POSTHOG_HOST as string | undefined;
const ACTIVE =
  Boolean(TOKEN && HOST) && typeof window !== 'undefined' && typeof navigator !== 'undefined' && !navigator.webdriver;

const analytics = createAnalytics({
  enabled: ACTIVE,
  loader: async () => {
    const { default: posthog } = await import('posthog-js');
    posthog.init(TOKEN!, {
      api_host: HOST,
      ui_host: 'https://us.posthog.com',
      defaults: '2026-08-30',
      person_profiles: 'identified_only',
      session_recording: { maskAllInputs: true },
      // Clicks that change nothing (2026-12-30 audit: a locked board, a disabled square).
      capture_dead_clicks: true,
      // Browser-injected and opaque cross-origin errors aren't ours (errorNoise.ts).
      before_send: (event) => (isBrowserNoiseException(event as ExceptionLike) ? null : event),
    });
    return posthog as unknown as AnalyticsClient;
  },
});

/** Load and start PostHog after the first paint. Call once at boot. */
export function initAnalytics(): void {
  if (!ACTIVE) return;
  const start = () => void analytics.load();
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 4000 });
  else setTimeout(start, 1500);
}

export function identifyUser(user: AnalyticsUser): void {
  analytics.identify(user);
}

/** The session loaded with nobody signed in (AuthProvider). */
export function analyticsSignedOut(): void {
  analytics.signedOut();
}

/** A PostHog feature flag (undefined until PostHog loads, or with analytics off). Use through src/lib/experiments.ts. */
export function featureFlag(key: string): unknown {
  return analytics.flag(key);
}

export function setPersonProps(props: Props): void {
  analytics.setPersonProps(props);
}

/** A typed day-1 event (see AnalyticsEvent). */
export function track(event: AnalyticsEvent, props?: Props): void {
  analytics.capture(event, props);
}

/** An error the app caught itself (ErrorBoundary): reported as a PostHog exception. */
export function captureException(error: unknown, props?: Props): void {
  analytics.captureException(error, props);
}

/** Any custom event. Keep names snake_case, `object_verb` (e.g. `drill_completed`). */
export function captureEvent(event: string, props?: Props): void {
  analytics.capture(event, props);
}

// Sign-out or account switch: start a fresh anonymous person.
onSessionEnd(() => analytics.reset());
