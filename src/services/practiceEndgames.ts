import positions from '../generated/practiceEndgames.json';
import { rpc } from '../lib/api';
import { drillGoldFrom, type DrillGold } from './db/gold';
import { nextDrillDate } from '../models/blunder';
import { endgameScenarioFromJson, type EndgameScenario } from '../models/endgameScenario';
import { currentUserId } from './db/currentUser';

/**
 * The "Practice" section of /endgames (2026-12-19): a built-in set of
 * engine-checked endings (`npm run endgames:gen`). Each one is an
 * `EndgameScenario` with `practice` set, so the play-out, the mastery ladder
 * and the daily plan treat it like an endgame from the player's own games.
 * Progress lives in D1 `endgame_practice`, one row per position played.
 */
export interface PracticePosition {
  id: string;
  fen: string;
  color: string;
  target: string;
  type: string;
  /** `eg.practice.<name>`: a hand-picked ending with a name of its own. */
  name?: string;
}

export const PRACTICE_POSITIONS: readonly PracticePosition[] = positions;

type PracticeRow = Record<string, unknown> & { position_id: string };

/** The whole set, with the player's progress where they have some. */
export function practiceScenarios(rows: readonly PracticeRow[]): EndgameScenario[] {
  const byId = new Map(rows.map((r) => [r.position_id, r]));
  return PRACTICE_POSITIONS.map((p) => ({
    ...endgameScenarioFromJson({
      created_at: new Date(0).toISOString(),
      ...byId.get(p.id),
      id: `practice:${p.id}`,
      game_id: '',
      start_fen: p.fen,
      user_color: p.color,
      deserved_result: p.target,
    }),
    practice: { positionId: p.id, name: p.name ?? null },
  }));
}

export async function getPracticeEndgames(): Promise<EndgameScenario[]> {
  const userId = await currentUserId();
  if (!userId) return practiceScenarios([]);
  return practiceScenarios(await rpc<PracticeRow[]>('endgamePractice.list'));
}

/**
 * What a plan run or "Start" plays after the player's own endgames: started
 * ones that are due again, then new ones, then whatever comes back soonest.
 */
export function practiceOrder(list: readonly EndgameScenario[], now: Date = new Date()): EndgameScenario[] {
  const rank = (s: EndgameScenario) => (!s.nextDrillAt ? 1 : s.nextDrillAt <= now ? 0 : 2);
  return [...list].sort((a, z) => rank(a) - rank(z) || (a.nextDrillAt?.getTime() ?? 0) - (z.nextDrillAt?.getTime() ?? 0));
}

/** Persist a practice result on the SR ladder (see applyScenarioResult). */
export async function updatePracticeSr(s: EndgameScenario, opts: { solved?: boolean; missed?: boolean } = {}): Promise<DrillGold | null> {
  if (!s.practice) return null;
  const r = await rpc('endgamePractice.updateSr', {
    positionId: s.practice.positionId,
    solved: opts.solved === true,
    missed: opts.missed === true,
    patch: {
      status: s.status,
      attempts: s.attempts,
      last_played_at: (s.lastPlayedAt ?? new Date()).toISOString(),
      cycle_number: s.cycleNumber,
      times_correct: s.timesCorrect,
      times_attempted: s.timesAttempted,
      last_drill_failed: s.lastDrillFailed,
      last_drilled_at: (s.lastDrilledAt ?? new Date()).toISOString(),
      // A play-out with a take-back schedules nothing: the row stays due.
      ...(s.nextDrillAt || s.timesAttempted > 0 ? { next_drill_at: (s.nextDrillAt ?? nextDrillDate(s)).toISOString() } : {}),
    },
  });
  return drillGoldFrom(r);
}
