import { describe, expect, it } from 'vitest';
import { formatCountdown, isAccountDay0, nextLocalMidnight } from './dailyLimit';

describe('nextLocalMidnight', () => {
  it('is the coming midnight in the player timezone', () => {
    // 22:30 in New York (UTC-5 in January) → 01:30 UTC next day → midnight NY = 05:00 UTC.
    const now = new Date('2026-01-15T03:30:00.000Z');
    expect(nextLocalMidnight('America/New_York', now).toISOString()).toBe('2026-01-15T05:00:00.000Z');
    expect(nextLocalMidnight('UTC', now).toISOString()).toBe('2026-01-16T00:00:00.000Z');
    expect(nextLocalMidnight('Asia/Tokyo', now).toISOString()).toBe('2026-01-15T15:00:00.000Z');
  });

  it('falls back to UTC for an unknown zone', () => {
    const now = new Date('2026-01-15T03:30:00.000Z');
    expect(nextLocalMidnight('Not/AZone', now).toISOString()).toBe('2026-01-16T00:00:00.000Z');
  });
});

describe('formatCountdown', () => {
  it('shows hours + minutes, then minutes + seconds, then seconds', () => {
    expect(formatCountdown((4 * 3600 + 12 * 60 + 30) * 1000)).toBe('4h 12m');
    expect(formatCountdown((12 * 60 + 5) * 1000)).toBe('12m 05s');
    expect(formatCountdown(45_000)).toBe('45s');
    expect(formatCountdown(-5)).toBe('0s');
  });
});

describe('isAccountDay0', () => {
  const dateIn = (tz: string, d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  it('is the account’s first local day only', () => {
    expect(isAccountDay0('2027-01-01T03:00:00.000Z', 'UTC', '2027-01-01', dateIn)).toBe(true);
    expect(isAccountDay0('2027-01-01T03:00:00.000Z', 'America/New_York', '2027-01-01', dateIn)).toBe(false);
    expect(isAccountDay0('2026-12-31T10:00:00.000Z', 'UTC', '2027-01-01', dateIn)).toBe(false);
    expect(isAccountDay0(null, 'UTC', '2027-01-01', dateIn)).toBe(false);
    expect(isAccountDay0('not a date', 'UTC', '2027-01-01', dateIn)).toBe(false);
  });
});
