import type { FocusArea } from './onboardingQuestions';

/**
 * "Building your plan N%" on the onboarding screens (2026-12-16): how close
 * the first import is to a first drill. Fetching the first batch is the
 * first 40%, the first three games' analysis the rest; a position found in
 * those three (or the import finishing) is 100%. Never says 100 before then.
 */
export interface BuildInput {
  phase: 'fetching' | 'analyzing' | 'done' | 'error' | 'idle';
  fetched: number;
  analyzeIndex: number;
  blundersFound: number;
}

/** Games in the first batch (syncService FIRST_BATCH_GAMES) and games the first drill waits for. */
const FIRST_BATCH = 20;
const FIRST_GAMES = 3;

export function planBuildPercent(p: BuildInput): number {
  if (p.phase === 'done') return 100;
  if (p.phase === 'analyzing') {
    if (p.blundersFound > 0 && p.analyzeIndex >= FIRST_GAMES) return 100;
    return Math.round(40 + 57 * Math.min(1, p.analyzeIndex / FIRST_GAMES));
  }
  if (p.phase === 'fetching') return Math.round(4 + 34 * Math.min(1, p.fetched / FIRST_BATCH));
  return 0;
}

/** No progress for this long: say what is slow and offer Retry. */
export const STALL_MS = 25_000;

export type StallReason = 'site' | 'engine' | null;

/** What a stall is waiting on: the chess site (still fetching) or the engine (analyzing). */
export function stallReason(p: BuildInput, msSinceChange: number): StallReason {
  if (msSinceChange < STALL_MS || planBuildPercent(p) >= 100) return null;
  if (p.phase === 'fetching') return 'site';
  if (p.phase === 'analyzing') return 'engine';
  return null;
}

export type MiddleStep = 'openings' | 'endgames';

/**
 * The plan's steps after Blunders follow the player's focus picks: Endgames
 * comes before Openings when they picked Endgames first (or only Endgames).
 * Other picks (tactics, converting, defending) choose the course, not the order.
 */
export function middleStepOrder(focus: readonly FocusArea[] | null | undefined): MiddleStep[] {
  const list = focus ?? [];
  const o = list.indexOf('openings');
  const e = list.indexOf('endgames');
  if (e >= 0 && (o < 0 || e < o)) return ['endgames', 'openings'];
  return ['openings', 'endgames'];
}
