/**
 * The name to greet a player by (2026-12-31 audit: an email sign-up read "Hey
 * audit-a-e086cd"). A first name only when the player or their provider gave
 * one; an email sign-up's display name is its address's start
 * (EmailAuthForm), which is never a name. Then the chess handle, then none
 * (the copy has a name-less version). Only for the player's own screens:
 * public surfaces use publicName (src/lib/publicName.ts).
 */
export function greetingName(p: {
  displayName?: string | null;
  fullName?: string | null;
  email?: string | null;
  lichess?: string | null;
  chesscom?: string | null;
}): string | null {
  const local = p.email?.split('@')[0]?.trim().toLowerCase() ?? null;
  const real = (v: string | null | undefined) => {
    const s = v?.trim();
    if (!s || s.toLowerCase() === 'guest') return null;
    if (local && s.toLowerCase() === local) return null;
    return s.split(/\s+/)[0];
  };
  return real(p.displayName) ?? real(p.fullName) ?? p.lichess?.trim() ?? p.chesscom?.trim() ?? null;
}
