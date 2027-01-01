import { FREE_MAX_ENDGAMES, FREE_MAX_OPENINGS, FREE_MAX_POSITIONS } from './dailyGoal';

/**
 * Free players' daily limits: the same for everyone, whatever their plan asks
 * for (2026-12-20; a 10-blunder plan used to lock training at 10). They are
 * the most a free plan can hold. A used-up kind locks until local midnight;
 * supporters have no limits. Read them through `useDailyQuota()`.
 */
export type QuotaKind = 'positions' | 'openings' | 'endgames';

/**
 * Landing guests (anonymous accounts, 2026-12-03) train this many positions
 * from their own games, then the sign-up wall asks for an account
 * (GuestSignupWall). Signing up keeps the progress (guestMerge).
 */
export const GUEST_FREE_POSITIONS = 5;

export const FREE_DAILY_LIMIT: Record<QuotaKind, number> = {
  positions: FREE_MAX_POSITIONS,
  openings: FREE_MAX_OPENINGS,
  endgames: FREE_MAX_ENDGAMES,
};

/**
 * The generous arm of the day-0 test (DAY0_LIMIT in src/lib/experiments.ts):
 * a new account's first local day only, free, with no Baron perks.
 */
export const DAY0_GENEROUS_LIMIT: Record<QuotaKind, number> = {
  positions: 40,
  openings: 10,
  endgames: FREE_MAX_ENDGAMES,
};

/** Whether an account made at `createdAt` is on its first local day (`today` = localDate(tz)). */
export function isAccountDay0(createdAt: string | null | undefined, tz: string, today: string, dateIn: (tz: string, d: Date) => string): boolean {
  if (!createdAt) return false;
  const made = new Date(createdAt);
  if (Number.isNaN(made.getTime())) return false;
  return dateIn(tz, made) === today;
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
