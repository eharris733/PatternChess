import type { PlayStyle } from './maiaPolicy';

/**
 * How a story challenger plays at a target rating (Lichess scale, which is
 * what the Maia nets are trained on). Pure, so the bands are tested.
 *
 * - Under 1100: the 1100 net with slips (`blunderRate`) and a flatter
 *   choice, the same curve the Checkham ladder uses (600 → 0.15, 800 → 0.08,
 *   1000 → 0.03), extended down to 400.
 * - 1100 to 1900: the nearest Maia net at or under the target, sharpened a
 *   little when the target sits above it (Checkham's 1800 is the 1700 net
 *   at 1.3).
 * - 1900 to 2100: the 1900 net sharpened up to 1.6 (the Clown's trick).
 * - Above 2100: "Maia proposes, Stockfish vets". The 1900 net's styled odds
 *   pick among the moves a short MultiPV search keeps within `tolCp` of the
 *   best, so the play stays human and in character while getting stronger.
 *   The tolerance shrinks as the target rises.
 */

export const ELO_MIN = 400;
export const ELO_MAX = 3000;
export const MAIA_NETS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1900] as const;

export interface VetConfig {
  /** Moves within this many centipawns of the engine's best stay in play. */
  tolCp: number;
  movetimeMs: number;
  multiPv: number;
}

export interface EngineConfig {
  net: number;
  /** Multiplies the bot's own sharpness. */
  sharpnessMul: number;
  /** Chance per move of a slip (the net's top two moves skipped). */
  blunderRate: number;
  vet: VetConfig | null;
}

/** The player's rating plus the challenger's offset, clamped and rounded to 10. */
export function targetElo(rating: number, offset: number): number {
  const v = Math.round((rating + offset) / 10) * 10;
  return Math.max(ELO_MIN, Math.min(ELO_MAX, v));
}

function lerp(points: ReadonlyArray<readonly [number, number]>, x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

const SLIP_CURVE = [
  [400, 0.25],
  [600, 0.15],
  [800, 0.08],
  [1000, 0.03],
  [1100, 0],
] as const;
const FLAT_CURVE = [
  [400, 0.45],
  [600, 0.55],
  [800, 0.7],
  [1000, 0.85],
  [1100, 1],
] as const;
const TOL_CURVE = [
  [2100, 80],
  [2400, 45],
  [2600, 25],
  [2800, 10],
  [3000, 6],
] as const;
const TIME_CURVE = [
  [2100, 300],
  [2500, 600],
  [3000, 1200],
] as const;

export function engineFor(elo: number): EngineConfig {
  const e = Math.max(ELO_MIN, Math.min(ELO_MAX, elo));
  if (e < 1100) {
    return { net: 1100, sharpnessMul: lerp(FLAT_CURVE, e), blunderRate: lerp(SLIP_CURVE, e), vet: null };
  }
  if (e < 1900) {
    const net = [...MAIA_NETS].reverse().find((n) => n <= e) ?? 1100;
    return { net, sharpnessMul: 1 + ((e - net) / 100) * 0.3, blunderRate: 0, vet: null };
  }
  if (e <= 2100) {
    return { net: 1900, sharpnessMul: 1 + ((e - 1900) / 200) * 0.6, blunderRate: 0, vet: null };
  }
  return {
    net: 1900,
    sharpnessMul: 1.6,
    blunderRate: 0,
    vet: { tolCp: Math.round(lerp(TOL_CURVE, e)), movetimeMs: Math.round(lerp(TIME_CURVE, e)), multiPv: 5 },
  };
}

/**
 * The bot's personality at this strength: its multipliers kept, sharpness
 * scaled, and the slip rate the larger of the strength's and the bot's own
 * (Malluk keeps his reckless streak at any rating).
 */
export function styleAt(base: PlayStyle, cfg: EngineConfig): PlayStyle {
  return {
    ...base,
    sharpness: base.sharpness * cfg.sharpnessMul,
    blunderRate: Math.max(cfg.blunderRate, base.blunderRate ?? 0),
  };
}

export interface PvLine {
  /** UCI move. */
  move: string;
  /** Side-to-move score (mate mapped to ±10000-N). */
  cp: number;
}

/**
 * The vetted move: among the engine's lines within `tolCp` of the best, one
 * sampled by the bot's styled odds (`dist`). If the bot likes none of them,
 * the engine's best. `rand` in [0, 1).
 */
export function vetMove(dist: ReadonlyMap<string, number>, lines: readonly PvLine[], tolCp: number, rand: number): string | null {
  if (lines.length === 0) return null;
  const best = lines.reduce((a, b) => (b.cp > a.cp ? b : a));
  const allowed = lines.filter((l) => l.cp >= best.cp - tolCp);
  const weights = allowed.map((l) => dist.get(l.move) ?? 0);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return best.move;
  let acc = 0;
  for (let i = 0; i < allowed.length; i++) {
    acc += weights[i] / sum;
    if (rand < acc) return allowed[i].move;
  }
  return allowed[allowed.length - 1].move;
}
