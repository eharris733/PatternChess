import type { AuthUser } from '../auth/AuthProvider';
import type { UserProfile } from '../models/userProfile';
import { detectTimezone, localDate } from '../services/streakService';

/**
 * Lichess sign-ins share no email address (better-auth stores a placeholder),
 * so the daily plan had nowhere to go. They type one in before reaching the
 * app. Since feedback round 2 the address must also be confirmed before any
 * use: saving it mails the link at once (profile.update → the notifier's
 * sendConfirm), and the gate stays up until the link is clicked.
 *
 * Day two (2026-12-03, guest onboarding): a new account trains freely on the
 * day it signs up — most arrive mid-session from the guest sign-up wall — and
 * is asked for the address by the first session's summary (EmailAskCard).
 * The gate blocks from the next local day on. Accounts without a `createdAt`
 * (older sessions) are treated as day two.
 */
export function needsContactEmail(
  user: Pick<AuthUser, 'provider'> & { createdAt?: string | null } | null,
  profile: Pick<UserProfile, 'contactEmail' | 'contactEmailVerifiedAt'> & { timezone?: string | null } | null,
  now: Date = new Date(),
): boolean {
  if (!user || user.provider !== 'lichess' || !profile) return false;
  if (profile.contactEmail && profile.contactEmailVerifiedAt) return false;
  return !isSignupDay(user.createdAt ?? null, profile.timezone ?? null, now);
}

/** The account was created on the player's local today. */
export function isSignupDay(createdAt: string | null, timezone: string | null, now: Date = new Date()): boolean {
  if (!createdAt) return false;
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return false;
  const tz = timezone || detectTimezone();
  return localDate(tz, created) === localDate(tz, now);
}
