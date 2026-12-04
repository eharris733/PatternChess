/**
 * When a new player's first position starts (2026-12-03, guest onboarding).
 * Their games are still being analyzed, lost games first, so the first
 * position found is often not the biggest: wait a moment for a better one,
 * but never long. Pure; /training feeds it from the due queue and the import.
 */
export const FIRST_POSITION_GATE = {
  /** Start once this many games are analyzed… */
  minGamesAnalyzed: 3,
  /** …or a position this big (winning chances lost, %) is in… */
  bigSwing: 30,
  /** …or this long after the first position appeared. */
  maxWaitMs: 20_000,
} as const;

export interface FirstPositionInput {
  /** Positions ready to drill. */
  positions: number;
  /** The biggest of them (eval swing, %), 0 when none. */
  maxSwing: number;
  gamesAnalyzed: number;
  /** The import is over (finished or failed): start with whatever there is. */
  importDone: boolean;
  /** Milliseconds since the first position appeared (null before that). */
  msSinceFirst: number | null;
}

export function firstPositionReady(i: FirstPositionInput): boolean {
  if (i.positions === 0) return false;
  if (i.importDone) return true;
  return (
    i.gamesAnalyzed >= FIRST_POSITION_GATE.minGamesAnalyzed ||
    i.maxSwing >= FIRST_POSITION_GATE.bigSwing ||
    (i.msSinceFirst ?? 0) >= FIRST_POSITION_GATE.maxWaitMs
  );
}
