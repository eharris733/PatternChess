// "Mistakes from your own games on the lesson's idea": a SQL port of the
// app's matchCourseBlunders (src/lib/courseDrill.ts) over live positions,
// batched per course over many players. Opening courses count the opening's
// drills plus opening-phase tactics from games in that opening (and the
// course's colour), widening to tactics up to move 20 when there are fewer
// than 3; motif courses count tactics with one of the motifs; phase courses
// count that phase (endgame courses narrowed to one material family).

import type { Param } from '../db';
import type { WorkerCourse } from '../courses';
import { allForUsers } from './batch';

const OPENING_WIDEN_BELOW = 3;
const OPENING_WIDEN_MAX_MOVE = 20;

/** classifyEndgameType (src/chess/endgameType.ts): material family, kings and pawns ignored. */
export function endgameTypeOf(fen: string): string {
  const placement = fen.trim().split(/\s+/)[0] ?? '';
  const has = (chars: string) => [...placement].some((c) => chars.includes(c));
  const queen = has('qQ');
  const rook = has('rR');
  const minor = has('nNbB');
  if (!queen && !rook && !minor) return 'pawn';
  if (queen && rook) return 'mixed';
  if (queen) return minor ? 'queen-minor' : 'queen';
  if (rook) return minor ? 'rook-minor' : 'rook';
  return 'minor';
}

const marks = (xs: readonly unknown[]) => xs.map(() => '?').join(', ');

/** Matching live positions per player for one course (players with none are absent). */
export async function countCourseMistakes(
  db: D1Database,
  course: WorkerCourse,
  userIds: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (userIds.length === 0) return out;
  const { type, keys, color, endgameType } = course.topic;
  if (keys.length === 0) return out;

  if (type === 'opening') {
    const before: Param[] = [...keys, ...(color ? [color] : [])];
    const rows = await allForUsers<{ user_id: string; core: number; early: number }>(
      db,
      userIds,
      (ph) => `SELECT b.user_id,
                      sum(CASE WHEN b.kind = 'opening' OR (b.kind = 'tactic' AND b.phase = 'opening') THEN 1 ELSE 0 END) AS core,
                      sum(CASE WHEN b.kind = 'tactic' AND b.phase <> 'opening' AND b.move_number <= ${OPENING_WIDEN_MAX_MOVE} THEN 1 ELSE 0 END) AS early
               FROM blunders b JOIN games g ON g.id = b.game_id
               WHERE b.retired_at IS NULL
                 AND g.opening_family IN (${marks(keys)})
                 ${color ? 'AND g.user_color = ?' : ''}
                 AND b.user_id IN (${ph})
               GROUP BY b.user_id`,
      before,
      [],
      90 - before.length,
    );
    for (const r of rows) {
      const core = Number(r.core) || 0;
      const n = core >= OPENING_WIDEN_BELOW ? core : core + (Number(r.early) || 0);
      if (n > 0) out.set(r.user_id, n);
    }
    return out;
  }

  if (type === 'motif') {
    const rows = await allForUsers<{ user_id: string; n: number }>(
      db,
      userIds,
      (ph) => `SELECT b.user_id, count(*) AS n FROM blunders b
               WHERE b.retired_at IS NULL AND b.kind = 'tactic'
                 AND EXISTS (SELECT 1 FROM json_each(b.motifs) m WHERE m.value IN (${marks(keys)}))
                 AND b.user_id IN (${ph})
               GROUP BY b.user_id`,
      keys,
      [],
      90 - keys.length,
    );
    for (const r of rows) if (Number(r.n) > 0) out.set(r.user_id, Number(r.n));
    return out;
  }

  const phase = keys[0];
  const inPhase =
    phase === 'endgame'
      ? `(b.kind = 'endgame' OR (b.kind = 'tactic' AND b.phase = 'endgame'))`
      : `b.kind = 'tactic' AND b.phase = ?`;
  const before: Param[] = phase === 'endgame' ? [] : [phase];
  if (!endgameType) {
    const rows = await allForUsers<{ user_id: string; n: number }>(
      db,
      userIds,
      (ph) => `SELECT b.user_id, count(*) AS n FROM blunders b
               WHERE b.retired_at IS NULL AND ${inPhase} AND b.user_id IN (${ph})
               GROUP BY b.user_id`,
      before,
    );
    for (const r of rows) if (Number(r.n) > 0) out.set(r.user_id, Number(r.n));
    return out;
  }
  // One material family: classify each position's FEN (no column for it).
  const rows = await allForUsers<{ user_id: string; fen: string }>(
    db,
    userIds,
    (ph) => `SELECT b.user_id, b.fen FROM blunders b
             WHERE b.retired_at IS NULL AND ${inPhase} AND b.user_id IN (${ph})`,
    before,
  );
  for (const r of rows) if (endgameTypeOf(r.fen) === endgameType) out.set(r.user_id, (out.get(r.user_id) ?? 0) + 1);
  return out;
}
