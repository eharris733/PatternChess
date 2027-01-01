/**
 * The name a player goes by in public (leaderboards, the Baron sheet's row):
 * their Lichess handle, else their Chess.com handle, else a stable generated
 * "Knight 4821". Never the display name, which is the email's local part for
 * email sign-ups and the full Google name for Google ones (2026-12-30 audit).
 * Shared by the server (publicLabel) and the client (useBaronName).
 */

/** "Knight 1000"–"Knight 9999", the same every time for one account (FNV-1a of the id). */
export function generatedHandle(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `Knight ${1000 + (h % 9000)}`;
}

export function publicName(p: { id: string; lichess: string | null | undefined; chesscom: string | null | undefined }): string {
  return p.lichess || p.chesscom || generatedHandle(p.id);
}
