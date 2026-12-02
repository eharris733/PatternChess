// Batched per-player reads. D1 allows at most 100 bound parameters per
// statement, so player ids go in chunks (default 90, leaving room for a few
// extra parameters).

import { all, type Param } from '../db';

export function chunk<T>(xs: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

/**
 * Runs `sql(placeholders)` once per chunk of `ids` and concatenates the rows.
 * Parameters bind as [...before, ...idsChunk, ...after]; write the SQL so the
 * `?`s appear in that order, e.g.
 *   allForUsers(db, ids, (ph) => `SELECT … WHERE next_drill_at <= ? AND user_id IN (${ph})`, [nowIso])
 */
export async function allForUsers<T>(
  db: D1Database,
  ids: readonly string[],
  sql: (placeholders: string) => string,
  before: readonly Param[] = [],
  after: readonly Param[] = [],
  size = 90,
): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunk([...new Set(ids)], size)) {
    const ph = part.map(() => '?').join(', ');
    out.push(...(await all<T>(db, sql(ph), [...before, ...part, ...after])));
  }
  return out;
}
