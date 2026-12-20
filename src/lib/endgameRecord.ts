import type { EndgameType } from '../chess/endgameType';

/**
 * How the player's own endgames went, by kind (2026-12-20 feedback): the
 * reason to train one, in their numbers. "Level" and "ahead" are the material
 * when the ending began (`games.endgame`, src/chess/endgameOfGame.ts).
 */
export interface EndgameRecordRow {
  endgame: string | null;
  outcome: 'win' | 'loss' | 'draw' | null;
}

export type EndgameFact =
  | { kind: 'levelLost'; type: EndgameType; pct: number; n: number; of: number }
  | { kind: 'aheadMissed'; type: EndgameType; pct: number; n: number; of: number };

/** Endings of one kind it takes before a percentage means anything. */
export const MIN_RECORD_GAMES = 5;

/** One fact per kind of endgame: the level ones lost, else the better ones not won. */
export function endgameFacts(rows: readonly EndgameRecordRow[]): Map<EndgameType, EndgameFact> {
  const tally = new Map<string, { of: number; lost: number; won: number }>();
  for (const r of rows) {
    if (!r.endgame || !r.outcome || r.endgame === 'none') continue;
    const c = tally.get(r.endgame) ?? { of: 0, lost: 0, won: 0 };
    c.of++;
    if (r.outcome === 'loss') c.lost++;
    if (r.outcome === 'win') c.won++;
    tally.set(r.endgame, c);
  }
  const out = new Map<EndgameType, EndgameFact>();
  const types = new Set([...tally.keys()].map((k) => k.split(':')[0] as EndgameType));
  for (const type of types) {
    const level = tally.get(`${type}:level`);
    const ahead = tally.get(`${type}:ahead`);
    const pct = (n: number, of: number) => Math.round((100 * n) / of);
    if (level && level.of >= MIN_RECORD_GAMES && level.lost > 0) {
      out.set(type, { kind: 'levelLost', type, n: level.lost, of: level.of, pct: pct(level.lost, level.of) });
    } else if (ahead && ahead.of >= MIN_RECORD_GAMES && ahead.won < ahead.of) {
      const n = ahead.of - ahead.won;
      out.set(type, { kind: 'aheadMissed', type, n, of: ahead.of, pct: pct(n, ahead.of) });
    }
  }
  return out;
}
