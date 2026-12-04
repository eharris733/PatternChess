/**
 * `admin.signupChannels`: sign-ups in a window, by channel. The judging is the
 * pure `signupChannel` (src/lib/signupChannel.ts); this gathers the evidence:
 * the profile's first-touch columns (`signup_source`, `signup_referrer`,
 * `signup_landing_path`, `referred_by`) plus, for accounts from before
 * first-touch capture, the referrers their browser's landing-page visits
 * recorded in `funnel_events` (linked by `profiles.anon_id`).
 */
import { all } from '../db';
import {
  otherSiteHost,
  signupChannel,
  type SignupChannel,
  type SignupChannelsReport,
} from '../../../src/lib/signupChannel';

function tally<K extends string>(keys: K[]): Array<[K, number]> {
  const m = new Map<K, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Sign-ups created at or after `sinceIso`, skipping the account whose email is `excludeEmail`. */
export async function signupChannelsReport(
  db: D1Database,
  sinceIso: string,
  excludeEmail: string | null = null,
): Promise<SignupChannelsReport> {
  const [profiles, funnel] = await Promise.all([
    all<{
      anon_id: string | null;
      referred_by: string | null;
      signup_source: string | null;
      signup_referrer: string | null;
      signup_landing_path: string | null;
    }>(
      db,
      `SELECT p.anon_id, p.referred_by, p.signup_source, p.signup_referrer, p.signup_landing_path
         FROM profiles p
         LEFT JOIN "user" u ON u.id = p.id
        WHERE p.created_at >= ?1 AND (?2 IS NULL OR u.email IS NULL OR u.email <> ?2)
          AND coalesce(u.isAnonymous, 0) = 0`,
      [sinceIso, excludeEmail],
    ),
    all<{ anon_id: string; referrer: string }>(
      db,
      `SELECT f.anon_id, f.referrer FROM funnel_events f
         JOIN profiles p ON p.anon_id = f.anon_id
        WHERE p.created_at >= ? AND f.referrer IS NOT NULL AND f.referrer <> ''
        ORDER BY f.created_at`,
      [sinceIso],
    ),
  ]);

  // Per browser, the referrers its landing visits recorded, oldest first.
  const referrersByAnon = new Map<string, string[]>();
  for (const f of funnel) {
    const list = referrersByAnon.get(f.anon_id);
    if (list) list.push(f.referrer);
    else referrersByAnon.set(f.anon_id, [f.referrer]);
  }

  const channels: SignupChannel[] = [];
  const others: string[] = [];
  const paths: string[] = [];
  for (const p of profiles) {
    const funnelRefs = (p.anon_id && referrersByAnon.get(p.anon_id)) || [];
    const evidence = {
      referredBy: p.referred_by,
      signupSource: p.signup_source,
      signupReferrer: p.signup_referrer,
      // The first landing-visit referrer that names a channel (not ours, not OAuth).
      funnelReferrer: funnelRefs.find((r) => signupChannel({ funnelReferrer: r }) !== 'unknown') ?? null,
    };
    const channel = signupChannel(evidence);
    channels.push(channel);
    if (channel === 'other') others.push(otherSiteHost(evidence) ?? '(unknown host)');
    if (p.signup_landing_path) paths.push(p.signup_landing_path);
  }

  return {
    total: profiles.length,
    channels: tally(channels).map(([channel, count]) => ({ channel, count })),
    otherSites: tally(others).map(([host, count]) => ({ host, count })),
    landingPaths: tally(paths).map(([path, count]) => ({ path, count })),
    withLandingPath: paths.length,
  };
}
