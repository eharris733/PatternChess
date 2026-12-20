/**
 * A player's chess title ("NM", "FM"…), read from Lichess or Chess.com for
 * the usernames linked to the account and stored on the profile (migration
 * 0028). Only the server writes it, so nobody can type one in: there is no
 * `profile.update` column for it.
 */
import { first, nowIso, run } from './db';

/** FIDE and national titles. "BOT" and "LM" (an honorary Lichess one) aren't among them. */
const TITLES: ReadonlySet<string> = new Set(['GM', 'WGM', 'IM', 'WIM', 'FM', 'WFM', 'CM', 'WCM', 'NM', 'WNM']);

/** A title rarely changes: read it again after a week, or when a username changes. */
export const TITLE_TTL_MS = 7 * 86_400_000;
const TIMEOUT_MS = 5_000;

export function knownTitle(v: unknown): string | null {
  return typeof v === 'string' && TITLES.has(v.toUpperCase()) ? v.toUpperCase() : null;
}

/** The usernames a stored title was read for. */
export function titleKey(p: { lichess_username: string | null; chesscom_username: string | null }): string {
  return `${(p.lichess_username ?? '').toLowerCase()}|${(p.chesscom_username ?? '').toLowerCase()}`;
}

/** `title` of a public player profile: null when there is none; throws when the site didn't answer. */
async function titleAt(url: string, fetcher: typeof fetch): Promise<string | null> {
  const res = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'PatternChess/1.0 (+https://patternchess.com)' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new Error(`title lookup answered ${res.status}`);
  return knownTitle(((await res.json()) as { title?: unknown }).title);
}

/**
 * Re-read the title when it is a week old or was read for other usernames.
 * Runs after the response (`waitUntil`) and never throws. A site that doesn't
 * answer keeps the stored title, unless the usernames changed since.
 */
export async function refreshChessTitle(
  db: D1Database,
  userId: string,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<void> {
  try {
    const p = await first<{
      lichess_username: string | null;
      chesscom_username: string | null;
      chess_title: string | null;
      chess_title_for: string | null;
      chess_title_checked_at: string | null;
    }>(
      db,
      `SELECT lichess_username, chesscom_username, chess_title, chess_title_for, chess_title_checked_at
       FROM profiles WHERE id = ?`,
      [userId],
    );
    if (!p) return;
    const key = titleKey(p);
    const same = p.chess_title_for === key;
    if (same && p.chess_title_checked_at && now - Date.parse(p.chess_title_checked_at) < TITLE_TTL_MS) return;
    const save = (title: string | null, checkedAt: string | null) =>
      run(
        db,
        'UPDATE profiles SET chess_title = ?, chess_title_for = ?, chess_title_checked_at = ? WHERE id = ?',
        [title, key, checkedAt, userId],
      );
    try {
      const li = p.lichess_username?.trim();
      const cc = p.chesscom_username?.trim();
      const title =
        (li ? await titleAt(`https://lichess.org/api/user/${encodeURIComponent(li)}`, fetcher) : null) ??
        (cc ? await titleAt(`https://api.chess.com/pub/player/${encodeURIComponent(cc.toLowerCase())}`, fetcher) : null);
      await save(title, nowIso());
    } catch (e) {
      console.warn('[title] lookup failed', e instanceof Error ? e.message : e);
      // Another account's title never stays; a null date means "try again next time".
      if (!same && p.chess_title) await save(null, null);
    }
  } catch (e) {
    console.warn('[title] refresh failed', e instanceof Error ? e.message : e);
  }
}
