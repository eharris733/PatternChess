// Local calendar days as UTC instants, for loaders that count "yesterday" in
// the player's timezone (facts/recent.ts).

import { validTimezone } from '../rules/time';

const fmts = new Map<string, Intl.DateTimeFormat>();

function wallClock(t: number, tz: string): number {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    fmts.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(t))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
}

/** The UTC instant (ms) of 00:00 on `ymd` in `tz` (DST-safe; invalid zones = UTC). */
export function localMidnightUtc(ymd: string, tzIn: string | null | undefined): number {
  const tz = validTimezone(tzIn);
  const [y, m, d] = ymd.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d);
  // offset = wall clock - instant; two passes settle a DST change near midnight.
  let t = wall - (wallClock(wall, tz) - wall);
  t = wall - (wallClock(t, tz) - t);
  return t;
}
