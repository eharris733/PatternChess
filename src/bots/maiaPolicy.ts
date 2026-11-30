/**
 * Maia (lc0) policy: the 1858-move index table, UCI ↔ index mapping, and how
 * a bot turns the net's logits into a move (legal-move softmax, personality
 * bias, temperature). Pure: the iOS port is ios/PatternChess/Bots/MaiaPolicy.swift
 * and both are checked against tests/fixtures/maia-parity.json.
 *
 * lc0 conventions (verified against lc0 0.32.1's VerboseMoveStats indices):
 * - Moves are listed by from-square (a1, b1 … h8), then to-square, keeping
 *   every queen-line or knight jump (1792 moves), then 66 underpromotions
 *   (a7..h7 → rank 8, files left/straight/right, q r b each).
 * - The board is seen from the side to move: Black's moves are mirrored by
 *   rank (e7e5 → e2e4).
 * - Castling is king-takes-rook (e1g1 → e1h1, e1c1 → e1a1).
 * - A knight promotion uses the plain move's index (b7b8n → b7b8).
 */

const FILES = 'abcdefgh';

function square(file: number, rank: number): string {
  return FILES[file] + String(rank + 1);
}

function buildPolicyMoves(): string[] {
  const list: string[] = [];
  for (let fr = 0; fr < 8; fr++) {
    for (let ff = 0; ff < 8; ff++) {
      for (let tr = 0; tr < 8; tr++) {
        for (let tf = 0; tf < 8; tf++) {
          if (fr === tr && ff === tf) continue;
          const df = Math.abs(tf - ff);
          const dr = Math.abs(tr - fr);
          const queen = df === 0 || dr === 0 || df === dr;
          const knight = (df === 1 && dr === 2) || (df === 2 && dr === 1);
          if (queen || knight) list.push(square(ff, fr) + square(tf, tr));
        }
      }
    }
  }
  for (let ff = 0; ff < 8; ff++) {
    for (const d of [-1, 0, 1]) {
      const tf = ff + d;
      if (tf < 0 || tf > 7) continue;
      for (const p of ['q', 'r', 'b']) list.push(square(ff, 6) + square(tf, 7) + p);
    }
  }
  return list;
}

/** lc0's policy order: index → move (in the side-to-move frame). */
export const POLICY_MOVES: readonly string[] = buildPolicyMoves();
const INDEX = new Map(POLICY_MOVES.map((m, i) => [m, i]));
export const POLICY_SIZE = POLICY_MOVES.length; // 1858

function mirrorRank(sq: string): string {
  return sq[0] + String(9 - Number(sq[1]));
}

/** King moves that castle, in UCI's king-two-squares form → lc0's king-takes-rook. */
const CASTLE_TO_ROOK: Record<string, string> = {
  e1g1: 'e1h1',
  e1c1: 'e1a1',
  e8g8: 'e8h8',
  e8c8: 'e8a8',
};

/**
 * The policy index of a UCI move. `castle` = the move is a castling move
 * (the caller knows: a king on its home square moving two files).
 */
export function policyIndex(uci: string, blackToMove: boolean, castle = false): number {
  let m = uci.toLowerCase();
  if (castle && CASTLE_TO_ROOK[m.slice(0, 4)]) m = CASTLE_TO_ROOK[m.slice(0, 4)];
  let from = m.slice(0, 2);
  let to = m.slice(2, 4);
  let promo = m.slice(4, 5);
  if (blackToMove) {
    from = mirrorRank(from);
    to = mirrorRank(to);
  }
  if (promo === 'n') promo = '';
  const idx = INDEX.get(from + to + promo);
  if (idx === undefined) throw new Error(`no policy index for ${uci}`);
  return idx;
}

export interface LegalMove {
  uci: string;
  castle: boolean;
  /** Piece moving (p n b r q k). */
  piece: string;
  capture: boolean;
  check: boolean;
}

/** Softmax over the legal moves' logits (temperature 1, Maia's own odds). */
export function legalPolicy(
  logits: ArrayLike<number>,
  moves: readonly LegalMove[],
  blackToMove: boolean,
): Map<string, number> {
  const raw = moves.map((m) => logits[policyIndex(m.uci, blackToMove, m.castle)]);
  const max = Math.max(...raw);
  const exps = raw.map((x) => Math.exp(x - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return new Map(moves.map((m, i) => [m.uci, exps[i] / sum]));
}

/** A bot's style: small multipliers on the net's odds so play stays human. */
export interface PlayStyle {
  /** >1 sharpens toward the net's favourite, <1 flattens (more surprising moves). */
  sharpness: number;
  /** Multipliers by moving piece (p n b r q k). */
  piece?: Partial<Record<string, number>>;
  capture?: number;
  check?: number;
  /** Two-Knights-style mood swings: a second sharpness used on a coin flip. */
  wildSharpness?: number;
  /**
   * The weakest villains (below the 1100 net): the chance per move of a slip,
   * a move picked among the net's lower-ranked moves (`slipPolicy`).
   */
  blunderRate?: number;
}

/** A slip skips the net's top moves and picks among the rest. */
export const SLIP_SKIP_TOP = 2;

/**
 * The bot's move distribution: Maia's odds, reweighted by style, renormalised.
 * Moves under 0.5% after weighting are dropped so a style never plays nonsense.
 */
export function styledPolicy(
  policy: Map<string, number>,
  moves: readonly LegalMove[],
  style: PlayStyle,
  wild = false,
): Map<string, number> {
  const sharp = wild && style.wildSharpness ? style.wildSharpness : style.sharpness;
  const weights = moves.map((m) => {
    let w = Math.pow(policy.get(m.uci) ?? 0, sharp);
    w *= style.piece?.[m.piece] ?? 1;
    if (m.capture) w *= style.capture ?? 1;
    if (m.check) w *= style.check ?? 1;
    return w;
  });
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const out = new Map<string, number>();
  moves.forEach((m, i) => {
    const p = weights[i] / sum;
    if (p >= 0.005) out.set(m.uci, p);
  });
  const total = [...out.values()].reduce((a, b) => a + b, 0) || 1;
  for (const [k, v] of out) out.set(k, v / total);
  return out;
}

/**
 * A slip (a 600-rated hang): the legal moves ranked by Maia's odds (ties by
 * UCI), the top `SLIP_SKIP_TOP` skipped, the rest equally likely before the
 * style's piece/capture/check multipliers, so a slip still has the villain's
 * personality. With too few moves it is the ordinary `styledPolicy`.
 */
export function slipPolicy(
  policy: Map<string, number>,
  moves: readonly LegalMove[],
  style: PlayStyle,
): Map<string, number> {
  if (moves.length <= SLIP_SKIP_TOP) return styledPolicy(policy, moves, style);
  const ranked = [...moves].sort((a, b) => {
    const d = (policy.get(b.uci) ?? 0) - (policy.get(a.uci) ?? 0);
    return d !== 0 ? d : a.uci < b.uci ? -1 : a.uci > b.uci ? 1 : 0;
  });
  const rest = ranked.slice(SLIP_SKIP_TOP);
  const weights = rest.map((m) => {
    let w = style.piece?.[m.piece] ?? 1;
    if (m.capture) w *= style.capture ?? 1;
    if (m.check) w *= style.check ?? 1;
    return w;
  });
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return new Map(rest.map((m, i) => [m.uci, weights[i] / sum]));
}

/**
 * The distribution a bot samples from this move: a slip (`slip`, rolled
 * against `blunderRate` by the caller) or its styled odds (`wild` = Two
 * Knights' coin flip).
 */
export function botPolicy(
  policy: Map<string, number>,
  moves: readonly LegalMove[],
  style: PlayStyle,
  { wild = false, slip = false }: { wild?: boolean; slip?: boolean } = {},
): Map<string, number> {
  return slip ? slipPolicy(policy, moves, style) : styledPolicy(policy, moves, style, wild);
}

/** True when this move is a slip; `rand` in [0, 1). */
export function rollSlip(style: PlayStyle, rand: number): boolean {
  return (style.blunderRate ?? 0) > 0 && rand < (style.blunderRate ?? 0);
}

/** Sample one move. `rand` in [0, 1). Falls back to the most likely move. */
export function sampleMove(dist: Map<string, number>, rand: number): string {
  let acc = 0;
  let best = '';
  let bestP = -1;
  for (const [m, p] of dist) {
    acc += p;
    if (p > bestP) {
      best = m;
      bestP = p;
    }
    if (rand < acc) return m;
  }
  return best;
}
