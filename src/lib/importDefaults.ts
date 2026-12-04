import { ALL_TIME_CONTROLS, type TimeControlCategory } from '../services/chessApiService';

/**
 * What a new account imports (2026-12-03): rated games, no bullet. Bullet and
 * casual games are mostly noise for training, so they come in only when a
 * player has slim pickings otherwise (`SLIM_FIRST_IMPORT`). Mirrored by
 * `defaultProfileRow` (functions/_shared/auth.ts) and the iOS importer.
 */
export const DEFAULT_TIME_CONTROLS: TimeControlCategory[] = ['blitz', 'rapid', 'classical'];

/**
 * A first import under the default filters that finds fewer games than this
 * (the first batch) widens to every game: bullet and casual included, and the
 * profile keeps the wider filters so later syncs find games too.
 */
export const SLIM_FIRST_IMPORT = 20;

/** The filters a player has are still the defaults (never changed by hand). */
export function isDefaultImportFilter(ratedOnly: boolean, timeControls: readonly string[]): boolean {
  const tcs = new Set(timeControls);
  return ratedOnly && tcs.size === DEFAULT_TIME_CONTROLS.length && DEFAULT_TIME_CONTROLS.every((t) => tcs.has(t));
}

/** The profile after a slim first import widened it. */
export const WIDENED_IMPORT_PREFS = { preferred_rated_only: false, preferred_time_controls: ALL_TIME_CONTROLS } as const;
