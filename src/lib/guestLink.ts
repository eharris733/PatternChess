import { track } from './analytics';

/**
 * Funnel bookkeeping around the guest → account step (2026-12-03).
 *
 * The sign-up wall calls `markGuestLinking()` right before the OAuth redirect
 * (the page unloads, so nothing can be tracked after it). When the real
 * account comes back, AuthProvider calls `trackSignupOnce(user)`, which sends
 * `user_signed_up` once per new account (live since this change; older ones
 * exist only through scripts/posthog-backfill.mjs) and `guest_linked` when the
 * sign-in came from the wall.
 */

const LINKING_KEY = 'pc:guest-linking';
const TRACKED_PREFIX = 'pc:signup-tracked:';
/** An account this young was created by this sign-in. */
const NEW_ACCOUNT_MS = 30 * 60_000;
/** A wall click older than this didn't lead to this sign-in. */
const LINK_WINDOW_MS = 60 * 60_000;

interface LinkingMark {
  at: number;
  provider: string;
  attempted: number;
  solved: number;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function markGuestLinking(mark: Omit<LinkingMark, 'at'>): void {
  storage()?.setItem(LINKING_KEY, JSON.stringify({ ...mark, at: Date.now() }));
  storage()?.setItem(RESUME_KEY, String(Date.now()));
}

const RESUME_KEY = 'pc:plan-resume';

/**
 * The account that just signed up from the wall goes straight back into its
 * plan (2026-12-16): /training reads it (`peekPlanResume`, then `clearPlanResume`) on its first mount and starts
 * the Train step's plan run with a "Saved" note, instead of the picker. Kept
 * apart from the funnel mark, which AuthProvider consumes first.
 */
export function peekPlanResume(now = Date.now()): boolean {
  const raw = storage()?.getItem(RESUME_KEY);
  if (!raw) return false;
  const at = Number(raw);
  return Number.isFinite(at) && now - at <= LINK_WINDOW_MS;
}

export function clearPlanResume(): void {
  storage()?.removeItem(RESUME_KEY);
}

function takeLinkingMark(now: number): LinkingMark | null {
  const s = storage();
  const raw = s?.getItem(LINKING_KEY);
  if (!raw) return null;
  s?.removeItem(LINKING_KEY);
  try {
    const mark = JSON.parse(raw) as LinkingMark;
    return now - mark.at <= LINK_WINDOW_MS ? mark : null;
  } catch {
    return null;
  }
}

export function trackSignupOnce(
  user: { id: string; provider: string; createdAt: string | null },
  now = Date.now(),
): void {
  const s = storage();
  if (!s) return;
  const mark = takeLinkingMark(now);
  const created = user.createdAt ? Date.parse(user.createdAt) : NaN;
  const isNew = Number.isFinite(created) && now - created <= NEW_ACCOUNT_MS;
  if (mark) {
    track('guest_linked', { returning: !isNew, provider: user.provider, attempted: mark.attempted, solved: mark.solved });
  }
  if (!isNew || s.getItem(TRACKED_PREFIX + user.id)) return;
  s.setItem(TRACKED_PREFIX + user.id, '1');
  track('user_signed_up', { auth_provider: user.provider, from_guest: !!mark });
}
