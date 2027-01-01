import { describe, expect, it } from 'vitest';
import { redirectTo, stateCookie, stateMatches } from './discordOAuth';

const req = (cookie?: string) => new Request('https://patternchess.com/api/discord/callback', { headers: cookie ? { Cookie: cookie } : {} });

describe('Discord connection state', () => {
  it('accepts only the browser and the player who started', () => {
    const c = 'a=1; pc_discord_state=abc.user-1';
    expect(stateMatches(req(c), 'abc', 'user-1')).toBe(true);
    expect(stateMatches(req(c), 'abc', 'user-2')).toBe(false);
    expect(stateMatches(req(c), 'other', 'user-1')).toBe(false);
    expect(stateMatches(req(c), null, 'user-1')).toBe(false);
    expect(stateMatches(req(), 'abc', 'user-1')).toBe(false);
  });
  it('sets a locked-down cookie', () => {
    const res = redirectTo('/x', stateCookie(new URL('https://patternchess.com/'), 'v', 600));
    expect(res.headers.get('Set-Cookie')).toBe('pc_discord_state=v; Path=/api/discord; HttpOnly; SameSite=Lax; Max-Age=600; Secure');
  });
});
