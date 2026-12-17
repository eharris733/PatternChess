import type { BrillianceInsert } from '../models/brilliance';
import type { ParsedPosition } from '../services/pgnParserService';
import { classifyReviewMove, isBrilliant, materialSacrificed, SKIP_OPENING_PLIES, type ReviewPly } from './reviewLogic';

/** The engine's view of one position (side to move), as sync analysis has it. */
export interface PositionScore {
  scoreCp: number;
  bestMove: string | null;
}

/**
 * Brilliant moves of `playerSide` in an analyzed game, from the evals sync
 * analysis already has (no extra search). Great needs the second-best search,
 * which only game review runs, so analysis finds Brilliant only.
 */
export function findAnalysisBrilliancies(
  gameId: string,
  positions: readonly ParsedPosition[],
  evals: readonly PositionScore[],
  playerSide: 'white' | 'black' | null,
): BrillianceInsert[] {
  if (!playerSide) return [];
  const out: BrillianceInsert[] = [];
  for (let i = SKIP_OPENING_PLIES; i < positions.length - 1 && i < evals.length - 1; i++) {
    if (positions[i].sideToMove !== playerSide) continue;
    const p = analysisPly(positions, i, evals[i], evals[i + 1]);
    if (!p || !isBrilliant(p)) continue;
    out.push(brillianceRow(gameId, p, 'brilliant', 'analysis'));
  }
  return out;
}

/** The move from position `i` as a ReviewPly with sync analysis's evals (null when there's no move). */
export function analysisPly(
  positions: readonly ParsedPosition[],
  i: number,
  before: PositionScore,
  after: PositionScore,
): ReviewPly | null {
  const pos = positions[i];
  const next = positions[i + 1];
  if (!pos?.uciMove || !pos.sanMove || !next) return null;
  return {
    index: i,
    fenBefore: pos.fen,
    fenAfter: next.fen,
    san: pos.sanMove,
    uci: pos.uciMove,
    mover: pos.sideToMove,
    evalBefore: before.scoreCp,
    evalAfter: after.scoreCp,
    bestMove: before.bestMove,
  };
}

/** Brilliant and Great moves of the player's in a reviewed game. */
export function findReviewBrilliancies(
  gameId: string,
  plies: readonly ReviewPly[],
  userColor: 'white' | 'black',
): BrillianceInsert[] {
  const out: BrillianceInsert[] = [];
  for (const p of plies) {
    if (p.mover !== userColor || p.book) continue;
    const cls = classifyReviewMove(p);
    if (cls === 'brilliant' || cls === 'great') out.push(brillianceRow(gameId, p, cls, 'review'));
  }
  return out;
}

export function brillianceRow(gameId: string, p: ReviewPly, cls: 'brilliant' | 'great', source: 'analysis' | 'review'): BrillianceInsert {
  return {
    game_id: gameId,
    ply: p.index,
    fen: p.fenBefore,
    played_uci: p.uci,
    played_san: p.san,
    best_uci: p.bestMove,
    eval_before: p.evalBefore,
    eval_after: p.evalAfter,
    sacrifice_pawns: Math.max(0, materialSacrificed(p.fenBefore, p.uci)),
    class: cls,
    source,
  };
}
