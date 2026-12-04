/**
 * Landing guests (better-auth anonymous users, 2026-12-03) who never signed up.
 * A guest who signs up is merged into the real account and deleted at once
 * (functions/_shared/guestMerge.ts), so whatever is left after
 * GUEST_MAX_AGE_DAYS is abandoned: delete it with everything it owns.
 *
 * games.user_id and blunders.user_id are ON DELETE SET NULL (a Supabase-era
 * rule), so the guests' blunders and games go first; every other table
 * cascades from `user`. Their KV sessions
 * expire on their own (an orphan session signs itself out, AuthProvider).
 * Keep GUEST_MAX_AGE_DAYS in sync with functions/_shared/guestMerge.ts.
 */
export const GUEST_MAX_AGE_DAYS = 7;
/** Per run: the hourly job keeps up easily, and one run stays inside D1's limits. */
const BATCH = 50;

export async function deleteStaleGuests(db: D1Database, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - GUEST_MAX_AGE_DAYS * 86400_000).toISOString();
  const { results } = await db
    .prepare('SELECT id FROM user WHERE isAnonymous = 1 AND createdAt < ? LIMIT ?')
    .bind(cutoff, BATCH)
    .all<{ id: string }>();
  const ids = results.map((r) => r.id);
  if (ids.length === 0) return 0;
  const marks = ids.map(() => '?').join(', ');
  await db.batch([
    db.prepare(`DELETE FROM blunders WHERE user_id IN (${marks})`).bind(...ids),
    db.prepare(`DELETE FROM games WHERE user_id IN (${marks})`).bind(...ids),
    db.prepare(`DELETE FROM user WHERE isAnonymous = 1 AND id IN (${marks})`).bind(...ids),
  ]);
  return ids.length;
}
