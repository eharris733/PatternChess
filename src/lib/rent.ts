import { ESTATES } from './armoryArt';
import { mapById, rentDays, type Prize } from './journey';
import type { JourneyState } from '../services/db/journey';

const BASE_RENT: Record<string, number> = Object.fromEntries(ESTATES.map((e) => [e.id, e.rent]));

export interface HeldEstate {
  key: string;
  mapId: JourneyState['currentMap'];
  sq: string;
  id: Extract<Prize, { type: 'estate' }>['id'];
  /** Gold a training day, the cloak perk included. */
  rent: number;
}

/** Every estate the knight holds, with its rent a day (the cloak perk included). */
export function heldEstates(state: Pick<JourneyState, 'maps' | 'perks'>): HeldEstate[] {
  const pct = state.perks?.rent ?? 0;
  return state.maps.flatMap((m) =>
    m.claimed.flatMap((sq) => {
      const p = mapById(m.id)?.squares[sq]?.prize;
      return p?.type === 'estate' ? [{ key: `${m.id}:${sq}`, mapId: m.id, sq, id: p.id, rent: Math.round((BASE_RENT[p.id] ?? 0) * (1 + pct / 100)) }] : [];
    }),
  );
}

/**
 * The rent waiting on `today` (journey.collectRent pays it on a day you
 * trained): days held since the last collection, up to RENT_HOLD_DAYS. Shared
 * by the Estates panel, the plan card and the complete screen (audit 3.5/3.6).
 */
export function rentWaiting(state: Pick<JourneyState, 'rentPerDay' | 'rentThrough'>, today: string): { gold: number; days: number; collectedToday: boolean } {
  const days = state.rentPerDay > 0 ? rentDays(state.rentThrough, today) : 0;
  return { gold: days * state.rentPerDay, days, collectedToday: state.rentThrough === today };
}
