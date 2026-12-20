export type DeservedResult = 'win' | 'draw';
export type ScenarioStatus = 'pending' | 'passed' | 'failed';

/** Single source for status copy — used by /endgames and the dashboard card. */
export const SCENARIO_STATUS_LABEL: Record<ScenarioStatus, string> = {
  pending: 'Unplayed',
  passed: 'Rescued',
  failed: 'Try again',
};

/**
 * An endgame the user dropped points in: they held a winning (or holdable)
 * position in the endgame phase and the game ended worse. The play-out starts
 * from just before the first point-dropping mistake.
 */
export interface EndgameScenario {
  id: string;
  gameId: string;
  /** First point-dropping endgame blunder; null if the row was since deleted. */
  blunderId: string | null;
  startFen: string;
  userColor: 'white' | 'black';
  deservedResult: DeservedResult;
  actualResult: 'loss' | 'draw';
  status: ScenarioStatus;
  attempts: number;
  lastPlayedAt: Date | null;
  createdAt: Date;
  /** Deep re-check of the start position done (see endgameScenarioVerifier). */
  verifiedAt: Date | null;
  /** Set when that re-check found the position not actually holdable/winning. */
  retiredAt: Date | null;
  /** The re-check's eval of the start, in cp from the user's side. */
  verifyEvalCp: number | null;
  // Spaced repetition — the same ladder as blunders (advanceSr in
  // src/state/drills/applyDrillResult.ts; bucket via srBucket()).
  cycleNumber: number;
  timesCorrect: number;
  timesAttempted: number;
  lastDrillFailed: boolean;
  lastDrilledAt: Date | null;
  /** Null only before the SR migration's backfill reached the row (treated as due). */
  nextDrillAt: Date | null;
  /** Set on a practice position (src/services/practiceEndgames.ts): it comes from the built-in set, not from a game (`gameId` is ''). */
  practice?: { positionId: string; name: string | null };
}

/**
 * Scenario plus how egregious the drop was: winning chances lost (percent) by
 * the source blunder, joined client-side from the blunders table at scan time.
 * Null when the source blunder row no longer exists.
 */
export interface EndgameScenarioWithSeverity extends EndgameScenario {
  severity: number | null;
  /** The source blunder's eval before the mistake (cp, user's side); null if it's gone. */
  startEvalCp?: number | null;
}

/** A level ending still counts as holdable when the deep re-check says at least this. */
export const LEVEL_VERIFIED_MIN_CP = -50;

/**
 * A play-out to win starts only from a position the user was clearly better
 * in: over +1.00 for them (2026-12-08). One to hold may start level. Below that the trainer's "a negative score
 * fails" rule would fail sound moves, and players raged at positions that were
 * never winning.
 */
export const TRAINABLE_MIN_START_CP = 100;

/**
 * Whether a scenario is offered for training: the deep re-check's eval when
 * there is one, else the sync eval of the source blunder. A row with neither
 * stays until the verifier reaches it. Achievements still count every row.
 */
export function isTrainableScenario(
  s: Pick<EndgameScenario, 'verifiedAt' | 'verifyEvalCp' | 'deservedResult'> & { startEvalCp?: number | null },
): boolean {
  const hold = s.deservedResult === 'draw';
  if (s.verifiedAt && s.verifyEvalCp != null) return s.verifyEvalCp > (hold ? LEVEL_VERIFIED_MIN_CP - 1 : TRAINABLE_MIN_START_CP);
  if (s.startEvalCp != null) return s.startEvalCp > (hold ? -TRAINABLE_MIN_START_CP - 1 : TRAINABLE_MIN_START_CP);
  return true;
}

/** The start's eval in cp from the user's side: the re-check's, else the sync one. */
export function startCp(s: { verifyEvalCp?: number | null; startEvalCp?: number | null }): number | null {
  return s.verifyEvalCp ?? s.startEvalCp ?? null;
}

/**
 * A level ending from the player's own games that they went on to lose
 * (2026-12-20): the goal is the draw, and the side holding may read slightly
 * worse on the way, so it plays by the practice-hold rules.
 */
export function isLevelHold(
  s: Pick<EndgameScenario, 'deservedResult' | 'verifyEvalCp'> & { startEvalCp?: number | null },
): boolean {
  const cp = startCp(s);
  return s.deservedResult === 'draw' && cp != null && cp <= TRAINABLE_MIN_START_CP;
}

export function endgameScenarioFromJson(json: any): EndgameScenario {
  return {
    id: json.id as string,
    gameId: json.game_id as string,
    blunderId: (json.blunder_id as string | null) ?? null,
    startFen: json.start_fen as string,
    userColor: json.user_color === 'black' ? 'black' : 'white',
    deservedResult: json.deserved_result === 'draw' ? 'draw' : 'win',
    actualResult: json.actual_result === 'draw' ? 'draw' : 'loss',
    status:
      json.status === 'passed' ? 'passed' : json.status === 'failed' ? 'failed' : 'pending',
    attempts: (json.attempts as number | null) ?? 0,
    lastPlayedAt: json.last_played_at ? new Date(json.last_played_at as string) : null,
    createdAt: new Date(json.created_at as string),
    verifiedAt: json.verified_at ? new Date(json.verified_at as string) : null,
    retiredAt: json.retired_at ? new Date(json.retired_at as string) : null,
    verifyEvalCp: typeof json.verify_eval_cp === 'number' ? json.verify_eval_cp : null,
    cycleNumber: (json.cycle_number as number | null) ?? 0,
    timesCorrect: (json.times_correct as number | null) ?? 0,
    timesAttempted: (json.times_attempted as number | null) ?? 0,
    lastDrillFailed: !!json.last_drill_failed,
    lastDrilledAt: json.last_drilled_at ? new Date(json.last_drilled_at as string) : null,
    nextDrillAt: json.next_drill_at ? new Date(json.next_drill_at as string) : null,
  };
}

/** Due for review now (unplayed and never-scheduled scenarios count as due). */
export function isScenarioDue(s: Pick<EndgameScenario, 'nextDrillAt'>, now: Date = new Date()): boolean {
  return !s.nextDrillAt || s.nextDrillAt.getTime() <= now.getTime();
}
