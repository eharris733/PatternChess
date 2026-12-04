import { describe, expect, it } from 'vitest';
import { isSignupDay, needsContactEmail } from './emailGate';

describe('needsContactEmail', () => {
  const NOW = new Date('2026-12-03T20:00:00Z');
  const lichess = (createdAt: string | null) => ({ provider: 'lichess' as const, createdAt });
  const noEmail = { contactEmail: null, contactEmailVerifiedAt: null, timezone: 'America/New_York' };

  it('lets a new Lichess account train on its sign-up day, then asks from the next day', () => {
    expect(needsContactEmail(lichess('2026-12-03T19:00:00Z'), noEmail, NOW)).toBe(false);
    expect(needsContactEmail(lichess('2026-12-02T12:00:00Z'), noEmail, NOW)).toBe(true);
    expect(needsContactEmail(lichess('2026-12-03T19:00:00Z'), noEmail, new Date('2026-12-04T13:00:00Z'))).toBe(true);
  });

  it('uses the player\'s local day', () => {
    // 03:00 UTC on Dec 3 is still Dec 2 in New York.
    expect(isSignupDay('2026-12-03T03:00:00Z', 'America/New_York', new Date('2026-12-03T20:00:00Z'))).toBe(false);
    expect(isSignupDay('2026-12-03T03:00:00Z', 'UTC', new Date('2026-12-03T20:00:00Z'))).toBe(true);
  });

  it('asks a Lichess sign-in without an address', () => {
    expect(needsContactEmail({ provider: 'lichess' }, { contactEmail: null, contactEmailVerifiedAt: null })).toBe(true);
  });

  it('keeps a Lichess sign-in at the gate until the address is confirmed', () => {
    expect(needsContactEmail({ provider: 'lichess' }, { contactEmail: 'me@example.com', contactEmailVerifiedAt: null })).toBe(true);
    expect(needsContactEmail({ provider: 'lichess' }, { contactEmail: 'me@example.com', contactEmailVerifiedAt: new Date() })).toBe(false);
  });

  it('never asks accounts that came with an address', () => {
    expect(needsContactEmail({ provider: 'google' }, { contactEmail: null, contactEmailVerifiedAt: null })).toBe(false);
    expect(needsContactEmail({ provider: 'email' }, { contactEmail: null, contactEmailVerifiedAt: null })).toBe(false);
  });

  it('waits for the profile', () => {
    expect(needsContactEmail({ provider: 'lichess' }, null)).toBe(false);
    expect(needsContactEmail(null, null)).toBe(false);
  });
});
