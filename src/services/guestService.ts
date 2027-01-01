import type { TimeControlCategory } from './chessApiService';
import { DEFAULT_TIME_CONTROLS } from '../lib/importDefaults';
import { authClient } from '../lib/authClient';
import { authService } from './authService';
import { updateOwnProfile } from './db/profiles';
import type { DemoPlatform } from './landingDemoService';

/**
 * Landing guests (2026-12-03): typing a username on the landing page makes a
 * better-auth anonymous account and points it at that username, so the normal
 * sync → analysis → /training pipeline runs before any sign-up. The sign-up
 * wall after GUEST_FREE_POSITIONS (src/lib/dailyLimit.ts) turns it into a real
 * account; the server moves the guest's games and progress over
 * (functions/_shared/guestMerge.ts).
 */

/** When the guest started (ms), for `guest_first_position_ready`. Per tab. */
const STARTED_KEY = 'pc:guest-started-at';

export class GuestStartError extends Error {
  constructor(readonly code: 'rate-limited' | 'network') {
    super(code);
  }
}

/**
 * Sign in as a guest (unless the browser already holds a session) and set the
 * username. New accounts train on rated games only, like every sign-up, in
 * the time controls the onboarding picked (2026-12-16; the defaults otherwise).
 */
export async function startGuestSession(
  platform: DemoPlatform,
  username: string,
  timeControls: TimeControlCategory[] = DEFAULT_TIME_CONTROLS,
): Promise<void> {
  const current = await authClient.getSession().catch(() => null);
  if (!current?.data?.user) {
    const res = await authClient.signIn.anonymous();
    if (res.error) {
      throw new GuestStartError(res.error.status === 429 ? 'rate-limited' : 'network');
    }
  }
  await updateOwnProfile(
    platform === 'lichess'
      ? { lichess_username: username, chesscom_username: null, preferred_rated_only: true, preferred_time_controls: timeControls }
      : { chesscom_username: username, lichess_username: null, preferred_rated_only: true, preferred_time_controls: timeControls },
  );
  try {
    sessionStorage.setItem(STARTED_KEY, String(Date.now()));
  } catch {
    // storage blocked: the timing event just goes without a duration
  }
}

/**
 * A direct sign-up picked where it plays and its time controls (2026-12-19):
 * save them, which starts the import. The other site's username stays as is.
 */
export async function startAccountImport(
  platform: DemoPlatform,
  username: string,
  timeControls: TimeControlCategory[],
): Promise<void> {
  await updateOwnProfile({
    ...(platform === 'lichess' ? { lichess_username: username } : { chesscom_username: username }),
    preferred_rated_only: true,
    preferred_time_controls: timeControls,
  });
  // Games analyzed before this account existed: best effort, never in the way.
  void authService.claimAnonymousData(username, platform === 'lichess' ? 'lichess' : 'chess.com').catch((e) => console.warn('[onboarding] claimAnonymousData failed', e));
}

/** Milliseconds since this tab started the guest, null when unknown. */
export function msSinceGuestStart(now = Date.now()): number | null {
  try {
    const at = Number(sessionStorage.getItem(STARTED_KEY));
    return at > 0 ? now - at : null;
  } catch {
    return null;
  }
}

/**
 * "Not you?" / "Try another username": drop this guest (its games go with it,
 * deleteAnonymousUser) and start over on the landing page. Falls back to a
 * plain sign-out; the notifier's cleanup deletes the guest later then.
 */
export async function endGuest(): Promise<void> {
  try {
    const res = await authClient.deleteAnonymousUser();
    if (!res.error) return;
  } catch {
    // fall through to sign-out
  }
  await authClient.signOut().catch(() => {});
}
