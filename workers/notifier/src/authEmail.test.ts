import { describe, expect, it, vi } from 'vitest';
import { isAuthLink, renderAuthEmail, sendAuthEmail } from './authEmail';

const env = (mode = 'live') => ({
  EMAIL: { send: vi.fn(async () => ({ messageId: 'm1' })) } as unknown as SendEmail,
  SEND_MODE: mode,
  TEST_RECIPIENTS: 'me@example.com',
});

describe('auth emails', () => {
  it('renders each kind with its link and no unsubscribe', () => {
    for (const kind of ['verify', 'reset', 'magic'] as const) {
      const e = renderAuthEmail(kind, 'https://patternchess.com/api/auth/verify-email?token=abc&callbackURL=%2Ftraining');
      expect(e.html).toContain('https://patternchess.com/api/auth/verify-email?token=abc&amp;callbackURL=%2Ftraining');
      expect(e.text).toContain('token=abc');
      expect(e.html.toLowerCase()).not.toContain('unsubscribe');
      expect(e.replyTo).toBe(false);
    }
  });

  it('sends to a real address with a real link', async () => {
    const e = env();
    expect(await sendAuthEmail(e, { kind: 'reset', to: 'ada@example.com', url: 'https://patternchess.com/r' })).toEqual({ sent: true });
    expect(e.EMAIL.send).toHaveBeenCalledOnce();
  });

  it('refuses junk', async () => {
    const e = env();
    expect((await sendAuthEmail(e, { kind: 'spam', to: 'ada@example.com', url: 'https://x.y' })).reason).toBe('bad_kind');
    expect((await sendAuthEmail(e, { kind: 'verify', to: 'x1@lichess.invalid', url: 'https://x.y' })).reason).toBe('bad_address');
    expect((await sendAuthEmail(e, { kind: 'verify', to: 'ada@example.com', url: 'javascript:alert(1)' })).reason).toBe('bad_url');
    expect(e.EMAIL.send).not.toHaveBeenCalled();
    expect(isAuthLink('https://user:pw@evil.test/')).toBe(false);
  });

  it('honours SEND_MODE like every other email', async () => {
    const e = env('test');
    expect(await sendAuthEmail(e, { kind: 'verify', to: 'ada@example.com', url: 'https://patternchess.com/v' })).toEqual({ sent: false, reason: 'test_mode' });
    expect((await sendAuthEmail(e, { kind: 'verify', to: 'me@example.com', url: 'https://patternchess.com/v' })).sent).toBe(true);
  });
});
