/**
 * "Finding your first position" on the plan screen (2026-12-16, reworked
 * 2026-12-19): how close the first import is to a first drill. Fetching the
 * first batch is the first 40% and the first three games' analysis takes it to
 * 75%. A position found by then is 100%; with clean games the bar keeps moving
 * a little per game, so it never sits full while the search goes on.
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
    if (p.analyzeIndex <= FIRST_GAMES) return Math.round(40 + 35 * (p.analyzeIndex / FIRST_GAMES));
    return Math.round(75 + 20 * (1 - 0.9 ** (p.analyzeIndex - FIRST_GAMES)));
  }
  if (p.phase === 'fetching') return Math.round(4 + 34 * Math.min(1, p.fetched / FIRST_BATCH));
  return 0;
}

/**
 * A tab whose import isn't running (a reload after it finished): nothing more
 * will arrive here, so the plan opens training, which knows what's there.
 */
export const IDLE_READY_MS = 4000;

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
