// Audit row 3.7 (2026-12-30): the knight's journey as plain facts in the
// streak-at-risk and daily-plan emails: rent waiting on the estates and the
// gold still needed for the next jump. No Baron pitch (transactional only).
// The rules are the app's own (src/lib/journeyFacts.ts), fed from the same
// tables journey.state reads. Crown squares count as closed (the Worker
// doesn't read supporter status), so the next jump is an ordinary square.
import { journeyFacts, type JourneyFacts } from '../../../../src/lib/journeyFacts';
import { localTime } from '../rules/time';
import { allForUsers } from './batch';
import type { ContentLoader } from './types';

interface StateRow {
  user_id: string;
  map: string | null;
  positions: string | null;
  rent_through: string | null;
}
interface SquareRow {
  user_id: string;
  map: string;
  square: string;
}
interface ItemRow {
  user_id: string;
  item_id: string;
  level: number;
}
interface GoldRow {
  user_id: string;
  gold: number;
}

function parsePositions(raw: string | null): Record<string, string> {
  try {
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === 'object' ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export const journeyLoader: ContentLoader<'journey'> = {
  field: 'journey',
  kinds: ['streak_at_risk', 'daily_plan'],
  async load(db, rows, now) {
    const ids = rows.map((r) => r.userId);
    const [states, squares, items, gold] = await Promise.all([
      allForUsers<StateRow>(db, ids, (ph) => `SELECT user_id, map, positions, rent_through FROM journey_state WHERE user_id IN (${ph})`),
      allForUsers<SquareRow>(db, ids, (ph) => `SELECT user_id, map, square FROM journey_squares WHERE user_id IN (${ph})`),
      allForUsers<ItemRow>(db, ids, (ph) => `SELECT user_id, item_id, level FROM armory_items WHERE equipped = 1 AND user_id IN (${ph})`),
      allForUsers<GoldRow>(db, ids, (ph) => `SELECT user_id, coalesce(sum(amount), 0) AS gold FROM gold_ledger WHERE user_id IN (${ph}) GROUP BY user_id`),
    ]);
    const group = <T extends { user_id: string }>(xs: T[]) => {
      const m = new Map<string, T[]>();
      for (const x of xs) m.set(x.user_id, [...(m.get(x.user_id) ?? []), x]);
      return m;
    };
    const stateBy = new Map(states.map((s) => [s.user_id, s]));
    const squaresBy = group(squares);
    const itemsBy = group(items);
    const goldBy = new Map(gold.map((g) => [g.user_id, Number(g.gold) || 0]));
    const out = new Map<string, JourneyFacts>();
    for (const r of rows) {
      const st = stateBy.get(r.userId);
      const claimed = (squaresBy.get(r.userId) ?? []).map((s) => ({ map: s.map, square: s.square }));
      // Never started the journey: nothing to tell.
      if (!st && claimed.length === 0) continue;
      const today = localTime(now, r.facts.timezone).today;
      out.set(
        r.userId,
        journeyFacts(
          {
            map: st?.map ?? null,
            positions: parsePositions(st?.positions ?? null),
            rentThrough: st?.rent_through ?? null,
            claimed,
            equipped: (itemsBy.get(r.userId) ?? []).map((i) => ({ id: i.item_id, level: Number(i.level) || 1 })),
            gold: goldBy.get(r.userId) ?? 0,
            baron: false,
          },
          today,
        ),
      );
    }
    return out;
  },
};
