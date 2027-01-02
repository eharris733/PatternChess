import { captureEvent, featureFlag } from './analytics';

/**
 * A/B tests (2026-12-31 Baron audit). A player's variant comes from the
 * PostHog flag when PostHog has one for them, else from a hash of their id
 * (so the split still runs in dev, with analytics off, or before the flag is
 * created), and is then kept per browser, so a player never sees both
 * versions. Each exposure is logged once as `experiment_exposed`, and the
 * variant rides on the test's own events.
 */

/** "Make your knight" between the guest drills and the sign-up wall (knight) or not (none). */
export const KNIGHT_WALL = { key: 'knight-before-wall', variants: ['knight', 'none'] as const };
export type KnightWallVariant = (typeof KNIGHT_WALL.variants)[number];

/**
 * A new account's first day: the usual free limits (standard) or 40 positions
 * and 10 opening reviews (generous), judged on day-7 return (audit row 3.1).
 * Flag-only: nobody is enrolled until the PostHog flag `day0-limit` exists
 * and names a variant for them, so creating the flag is the decision.
 */
export const DAY0_LIMIT = { key: 'day0-limit', variants: ['standard', 'generous'] as const, flagOnly: true };
export type Day0LimitVariant = (typeof DAY0_LIMIT.variants)[number];

interface AbTest<V extends string> {
  key: string;
  variants: readonly V[];
  /** No flag → the first variant (the control), neither kept nor logged, so the flag can still enroll them later. */
  flagOnly?: boolean;
}

/** A stable share in [0, 1) for an id (FNV-1a). */
export function idShare(id: string, salt = ''): number {
  let h = 0x811c9dc5;
  for (const ch of salt + ':' + id) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

/** The pure rule: the flag's value when it is one of the variants, else the id's half. */
export function pickVariant<V extends string>(variants: readonly V[], uid: string, key: string, flag: unknown): { variant: V; source: 'flag' | 'hash' } {
  if (typeof flag === 'string' && (variants as readonly string[]).includes(flag)) return { variant: flag as V, source: 'flag' };
  const i = Math.min(variants.length - 1, Math.floor(idShare(uid, key) * variants.length));
  return { variant: variants[i], source: 'hash' };
}

const storeKey = (key: string, uid: string) => `pc:exp:${key}:${uid}`;

/**
 * Testing overrides (walkthrough F14): `?limits=standard|generous` picks the
 * day-0 arm and `?knight=knight|none` the knight test, kept for this browser.
 * Only in dev, on preview deploys (*.pages.dev) and for admins, so a shared
 * production link can never raise anyone's limits. `?limits=` also applies
 * the generous limits past the account's first day, so any test account can
 * try either arm.
 */
const URL_OVERRIDES: Record<string, string> = { limits: DAY0_LIMIT.key, knight: KNIGHT_WALL.key };
const overrideKey = (key: string) => `pc:exp-override:${key}`;

function overridesAllowed(admin: boolean): boolean {
  if (import.meta.env.DEV || admin) return true;
  try {
    return /\.pages\.dev$/.test(window.location.hostname);
  } catch {
    return false;
  }
}

/** Reads `?limits=` / `?knight=` once at boot (main.tsx); `?limits=off` clears it. */
export function captureExperimentOverrides(admin = false): void {
  if (!overridesAllowed(admin)) return;
  try {
    const params = new URLSearchParams(window.location.search);
    for (const [param, key] of Object.entries(URL_OVERRIDES)) {
      const v = params.get(param);
      if (v == null) continue;
      if (v === 'off' || v === '') localStorage.removeItem(overrideKey(key));
      else localStorage.setItem(overrideKey(key), v);
    }
  } catch {
    /* private mode */
  }
}

/** A tester's forced variant for `test`, when one is set and valid. */
export function experimentOverride<V extends string>(test: AbTest<V>): V | null {
  try {
    const v = localStorage.getItem(overrideKey(test.key));
    return v && (test.variants as readonly string[]).includes(v) ? (v as V) : null;
  } catch {
    return null;
  }
}

/** The player's variant of a test: kept once chosen, logged on first use. */
export function variantFor<V extends string>(test: AbTest<V>, uid: string): V {
  const forced = experimentOverride(test);
  if (forced) return forced;
  try {
    const kept = localStorage.getItem(storeKey(test.key, uid));
    if (kept && (test.variants as readonly string[]).includes(kept)) return kept as V;
  } catch {
    // Private mode: choose again (the hash gives the same answer).
  }
  const { variant, source } = pickVariant(test.variants, uid, test.key, featureFlag(test.key));
  if (test.flagOnly && source === 'hash') return test.variants[0];
  try {
    localStorage.setItem(storeKey(test.key, uid), variant);
  } catch {
    // Kept for this page only.
  }
  captureEvent('experiment_exposed', { experiment: test.key, variant, source });
  return variant;
}
