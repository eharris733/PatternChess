import { openingsPerDay, PLAYOUTS_PER_DAY, type CommitmentLevel } from './dailyGoal';

/**
 * Free players' daily limits (feedback round 3): once a day's plan step is
 * done, that kind of training locks until local midnight. Supporters have no
 * limits. The positions limit is the plan's Train goal (`effectiveGoals`), the
 * other two are the plan's fixed steps. Read them through `useDailyQuota()`.
 */
export type QuotaKind = 'positions' | 'openings' | 'endgames';

/**
 * Landing guests (anonymous accounts, 2026-12-03) train this many positions
 * from their own games, then the sign-up wall asks for an account
 * (GuestSignupWall). Signing up keeps the progress (guestMerge).
 */
export const GUEST_FREE_POSITIONS = 5;

/** The openings and endgames limits for a plan (openings: 3 on Casual, else 5). */
export function fixedDailyLimit(kind: Exclude<QuotaKind, 'positions'>, level: CommitmentLevel | null | undefined): number {
  return kind === 'openings' ? openingsPerDay(level) : PLAYOUTS_PER_DAY;
}

/**
 * Which limits a /training focus draws on. Opening sessions use the openings
 * limit. Everything else trains positions, and an endgame focus (the
 * "Endgame positions" tile, the Endgame phase chip) also stops once the
 * day's endgames are done: players count it as their endgames.
 */
export function quotaKindsFor(focus: { kindFilter?: string | null; phaseFilter?: string | null }): QuotaKind[] {
  if (focus.kindFilter === 'opening') return ['openings'];
  if (focus.phaseFilter === 'endgame') return ['positions', 'endgames'];
  return ['positions'];
}

/** Wall-clock parts of `now` in `tz` (falls back to UTC for an unknown zone). */
function wallClock(tz: string, now: Date): { h: number; m: number; s: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(now);
  } catch {
    return { h: now.getUTCHours(), m: now.getUTCMinutes(), s: now.getUTCSeconds() };
  }
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { h: get('hour') % 24, m: get('minute'), s: get('second') };
}

/**
 * The next local midnight in `tz`: when today's limits reset (the plan's
 * `today` is `localDate(tz)`, so this is when it rolls over). On a DST change
 * day it can be an hour off, which only moves the countdown.
 */
export function nextLocalMidnight(tz: string, now: Date = new Date()): Date {
  const { h, m, s } = wallClock(tz, now);
  const sinceMidnightMs = ((h * 60 + m) * 60 + s) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() + 86_400_000 - sinceMidnightMs);
}

/** "4h 12m", "12m 05s", "45s": the time left until a limit resets. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
