import { describe, expect, it } from 'vitest';
import { greetingName } from './greetingName';

describe('greetingName', () => {
  it('uses a real first name', () => {
    expect(greetingName({ displayName: 'Ada Lovelace', email: 'ada@example.com' })).toBe('Ada');
    expect(greetingName({ fullName: 'Grace Hopper', email: 'g@example.com' })).toBe('Grace');
  });

  it("never greets by the email address's start", () => {
    expect(greetingName({ displayName: 'audit-a-e086cd', email: 'audit-a-e086cd@example.com' })).toBeNull();
    expect(greetingName({ displayName: 'Audit-A-E086CD', email: 'audit-a-e086cd@example.com', lichess: 'magnus' })).toBe('magnus');
  });

  it('falls back to the chess handle, then nothing', () => {
    expect(greetingName({ displayName: null, chesscom: 'hikaru' })).toBe('hikaru');
    expect(greetingName({ displayName: 'Guest' })).toBeNull();
    expect(greetingName({})).toBeNull();
  });
});
