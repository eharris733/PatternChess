// Local wall-clock time and the timestamp comparisons the rules use (each
// mirrors the SQL of the retired Postgres email_candidates()).

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export interface LocalTime {
  tz: string;
  hour: number;
  /** YYYY-MM-DD */
  today: string;
  yesterday: string;
  /** ISO day of week, 1 = Monday … 7 = Sunday. */
  isoDow: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat | null {
  const hit = formatters.get(tz);
  if (hit) return hit;
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    });
    formatters.set(tz, f);
    return f;
  } catch {
    return null;
  }
}

/** A known IANA zone, else UTC (Postgres checked pg_timezone_names). */
export function validTimezone(tz: string | null | undefined): string {
  return tz && formatter(tz) ? tz : 'UTC';
}

const DOW: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function ymd(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/** `now` on the wall clock of `tz` (invalid zones fall back to UTC). */
export function localTime(now: Date, tzIn: string | null | undefined): LocalTime {
  const tz = validTimezone(tzIn);
  const parts: Record<string, string> = {};
  for (const p of formatter(tz)!.formatToParts(now)) parts[p.type] = p.value;
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  return {
    tz,
    hour: Number(parts.hour) % 24,
    today: ymd(y, m, d),
    yesterday: ymd(y, m, d - 1),
    isoDow: DOW[parts.weekday] ?? 0,
  };
}

export const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** SQL `ts > p_now - interval`: false when ts is NULL. */
export function newerThan(iso: string | null, now: number, ago: number): boolean {
  const t = ms(iso);
  return t !== null && t > now - ago;
}

/** SQL `ts <= p_now - interval`: false when ts is NULL. */
export function atLeastAgo(iso: string | null, now: number, ago: number): boolean {
  const t = ms(iso);
  return t !== null && t <= now - ago;
}

/** SQL `ts IS NULL OR ts < p_now - interval`. */
export function nullOrOlderThan(iso: string | null, now: number, ago: number): boolean {
  const t = ms(iso);
  return t === null || t < now - ago;
}

/** Whole days between two YYYY-MM-DD dates (b - a). */
export function daysBetween(a: string, b: string): number {
  const n = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / DAY);
  };
  return n(b) - n(a);
}
