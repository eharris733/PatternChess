import { ESTATE_NAME, cheapestJump, jumpOptions, mapById, rentDays, rentPerDay } from './journey';
import { itemById, perkTotals } from './equipment';

/** What the journey tables hold for one player (journey_state, journey_squares, armory_items, gold_ledger). */
export interface JourneyRows {
  map: string | null;
  positions: Record<string, string>;
  rentThrough: string | null;
  claimed: ReadonlyArray<{ map: string; square: string }>;
  equipped: ReadonlyArray<{ id: string; level: number }>;
  gold: number;
  baron: boolean;
}

export interface JourneyFacts {
  /** Rent waiting today (pays on a day they train), 0 = none. */
  rentWaiting: number;
  /** The one estate's name when they hold exactly one ("Mill"), else null. */
  estate: string | null;
  estates: number;
  /** Gold still needed for the cheapest jump from where the knight stands; 0 = a jump is affordable now; null = none open. */
  goldToNextJump: number | null;
  /** No square claimed yet: the first jump is free. */
  firstJump: boolean;
}

/**
 * The journey's plain facts for an email (2026-12-30 audit, row 3.7), by the
 * same rules as journey.state (functions/_shared/rpc/journey.ts): rent a day
 * with the cloak perk, days held since the last collection, and the cheapest
 * jump on the current map with the jump discount.
 */
export function journeyFacts(r: JourneyRows, today: string): JourneyFacts {
  const worn = r.equipped.flatMap((e) => {
    const item = itemById(e.id);
    return item ? [{ item, level: e.level }] : [];
  });
  const perks = perkTotals(worn);
  const perDay = Math.round(rentPerDay(r.claimed) * (1 + perks.rent / 100));
  const estates = r.claimed.flatMap((c) => {
    const p = mapById(c.map)?.squares[c.square]?.prize;
    return p?.type === 'estate' ? [p.id] : [];
  });
  const rentWaiting = perDay > 0 ? rentDays(r.rentThrough, today) * perDay : 0;
  const firstJump = r.claimed.length === 0;
  const mapId = r.map ?? 'hamlet';
  const map = mapById(mapId);
  let goldToNextJump: number | null = null;
  if (map && !firstJump) {
    const next = cheapestJump(
      jumpOptions(
        map,
        { at: r.positions[mapId] ?? map.start, claimed: r.claimed.filter((c) => c.map === mapId).map((c) => c.square), open: true },
        { gold: r.gold, baron: r.baron, discountPct: perks.jumps, firstJump: false },
      ),
    );
    if (next) goldToNextJump = Math.max(0, next.cost - r.gold);
  }
  return {
    rentWaiting,
    estate: estates.length === 1 ? (ESTATE_NAME[estates[0]] ?? null) : null,
    estates: estates.length,
    goldToNextJump,
    firstJump,
  };
}
