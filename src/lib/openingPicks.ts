import type { Blunder } from '../models/blunder';
import type { TrainingFocus } from '../routes/training/trainingFocus';
import { drillOpeningKey, type OpeningDrillLike } from './openingFocus';
import { wonPct, type OpeningRow } from './openingTable';

/**
 * After an openings session (2026-12-19 feedback): "Keep going" stays on the
 * opening just played, and "Choose another opening" lists the rest. Pure.
 */

/** Drills one "Keep going" hands out. */
export const OPENING_SESSION_SIZE = 10;

/** The one opening a session drilled, or null when it mixed several. */
export function sessionOpeningKey(drills: readonly OpeningDrillLike[]): string | null {
  let key: string | null = null;
  for (const d of drills) {
    const k = drillOpeningKey(d);
    if (!k || (key && k !== key)) return null;
    key = k;
  }
  return key;
}

export interface OpeningPick {
  key: string;
  family: string;
  color: 'white' | 'black';
  /** Games in the time controls the player trains; 0 when the table has none. */
  games: number;
  /** Share of them won, in percent. */
  wonPct: number | null;
  drills: number;
}

/** Every opening with drills to play, most played first. */
export function openingPicks(drills: readonly OpeningDrillLike[], rows: readonly OpeningRow[]): OpeningPick[] {
  const counts = new Map<string, number>();
  for (const d of drills) {
    const k = drillOpeningKey(d);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return [...counts]
    .map(([key, n]) => ({
      key,
      family: key.slice(0, -2),
      color: key.endsWith('|w') ? ('white' as const) : ('black' as const),
      games: byKey.get(key)?.games ?? 0,
      wonPct: wonPct(byKey.get(key) ?? { games: 0, wins: 0 }),
      drills: n,
    }))
    .sort((a, b) => b.games - a.games || b.drills - a.drills || a.key.localeCompare(b.key));
}

/**
 * The next session of one opening: positions not just played first, then the
 * soonest due. Null when the opening has no drills.
 */
export function openingSession(
  drills: readonly Blunder[],
  key: string,
  label: string,
  justPlayed: ReadonlySet<string>,
): TrainingFocus | null {
  const at = (b: Blunder) => b.nextDrillAt?.getTime() ?? 0;
  const ids = drills
    .filter((d) => drillOpeningKey(d) === key)
    .sort((a, b) => Number(justPlayed.has(a.id)) - Number(justPlayed.has(b.id)) || at(a) - at(b))
    .slice(0, OPENING_SESSION_SIZE)
    .map((d) => d.id);
  return ids.length > 0 ? { blunderIds: ids, focusLabel: label, returnTo: '/openings' } : null;
}
