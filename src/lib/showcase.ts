import { Chess } from 'chess.js';
import type { Blunder } from '../models/blunder';
import type { Motif } from '../chess/motifs';
import { computeDrillLine } from '../chess/solutionLine';

/**
 * Showcase order (2026-11-30): a new player's first positions lead with the
 * biggest, most satisfying swings from their own games, so day one feels
 * winnable. Production data: attacking misses are solved more often than quiet
 * defensive ones (missed mate 74%, missed hanging piece 70%, defensive 55–58%),
 * and players who solved about half to two thirds on day one came back most.
 * Only the first `SHOWCASE_POSITIONS` first-attempt positions use it; after
 * that the canonical `sortDueQueue` order applies unchanged.
 */
export const SHOWCASE_POSITIONS = 30;

/** Winning shots the player missed: the satisfying kind to solve. */
const ATTACKING_MOTIFS: readonly Motif[] = [
  'missedMate',
  'hangingPiece',
  'missedFork',
  'missedSkewer',
  'missedPin',
  'missedDiscoveredAttack',
];
/** The easiest of those to see. */
const OBVIOUS_MOTIFS: readonly Motif[] = ['missedMate', 'hangingPiece'];
/** parseEvalCp maps "mate in N" to ±(10000 − N). */
const MATE_EVAL_ABS = 9000;
/** Mate in 1 or 2: `evalBefore` at or above this. */
const SHORT_MATE_EVAL = 10000 - 2;
/** Bonus for an easy find (see `isEasyFind`). */
export const EASY_FIND_BONUS = 15;

type ShowcaseInput = Pick<
  Blunder,
  'evalSwing' | 'evalBefore' | 'motifs' | 'fen' | 'solutionLine' | 'correctMoves'
>;

/** True when the row asks the player to find a winning shot they missed. */
export function isAttackingMiss(b: Pick<Blunder, 'motifs' | 'evalBefore'>): boolean {
  return b.evalBefore >= MATE_EVAL_ABS || b.motifs.some((m) => ATTACKING_MOTIFS.includes(m));
}

/** The engine's answer as a chess.js move (null when it doesn't replay). */
function bestMove(b: Pick<Blunder, 'fen' | 'solutionLine' | 'correctMoves'>) {
  const uci = b.solutionLine?.pv[0] ?? b.correctMoves[0]?.move;
  if (!uci || uci.length < 4) return null;
  try {
    return new Chess(b.fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

/**
 * An easy find (2026-12-03, guest onboarding): one move to play, and that move
 * is a capture, a check, or mate in 1–2. The kind a newcomer spots in seconds,
 * so their first positions land as wins. Derived from stored fields only.
 */
export function isEasyFind(b: ShowcaseInput, userMoveCount?: number): boolean {
  const moves = userMoveCount ?? computeDrillLine(b.fen, b.solutionLine, b.evalBefore).userMoveCount;
  if (moves > 1) return false;
  if (b.evalBefore >= SHORT_MATE_EVAL) return true;
  const move = bestMove(b);
  return !!move && (!!move.captured || move.san.includes('+') || move.san.includes('#'));
}

/**
 * Higher = better first impression: the swing (winning chances lost, %),
 * plus a bonus for a missed attacking shot (more for mates and free pieces)
 * and for an easy find, minus a penalty for quiet defensive moves and for
 * multi-move lines. The swing still dominates: a 60% swing beats an easy 20%.
 */
export function showcaseScore(b: ShowcaseInput): number {
  let score = b.evalSwing;
  if (isAttackingMiss(b)) score += 25;
  if (b.evalBefore >= MATE_EVAL_ABS || b.motifs.some((m) => OBVIOUS_MOTIFS.includes(m))) score += 10;
  if (b.motifs.includes('defensiveMistake')) score -= 20;
  const userMoveCount = computeDrillLine(b.fen, b.solutionLine, b.evalBefore).userMoveCount;
  if (userMoveCount > 1) score -= 10;
  if (isEasyFind(b, userMoveCount)) score += EASY_FIND_BONUS;
  return score;
}

/** A new (never attempted) tactic: the only rows the showcase reorders. */
function isShowcaseCandidate(b: Pick<Blunder, 'kind' | 'timesAttempted'>): boolean {
  return b.kind === 'tactic' && b.timesAttempted === 0;
}

/**
 * Best showcase rows first, never two from the same game in a row when another
 * game is available. Ties keep the input order.
 */
export function rankShowcase<T extends ShowcaseInput & Pick<Blunder, 'id' | 'gameId'>>(rows: T[]): T[] {
  const scored = rows
    .map((row, i) => ({ row, i, score: showcaseScore(row) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const out: T[] = [];
  let lastGame: string | null | undefined;
  while (scored.length > 0) {
    let pick = scored.findIndex((s) => s.row.gameId == null || s.row.gameId !== lastGame);
    if (pick < 0) pick = 0;
    const [next] = scored.splice(pick, 1);
    out.push(next.row);
    lastGame = next.row.gameId;
  }
  return out;
}

/**
 * Showcase order for a due queue already in `sortDueQueue` order: new tactics
 * ranked by `rankShowcase` first, then everything else in its existing order
 * (reviews, endgame play-outs and opening drills come after the showcase).
 */
export function showcaseOrder(queue: Blunder[]): Blunder[] {
  const candidates = queue.filter(isShowcaseCandidate);
  const rest = queue.filter((b) => !isShowcaseCandidate(b));
  return [...rankShowcase(candidates), ...rest];
}

/** Move these ids to the front, in the given order; the rest keep theirs. */
export function leadWith<T extends { id: string }>(queue: T[], ids: readonly string[]): T[] {
  if (ids.length === 0) return queue;
  const byId = new Map(queue.map((b) => [b.id, b]));
  const lead = ids.map((id) => byId.get(id)).filter((b): b is T => !!b);
  const leadIds = new Set(lead.map((b) => b.id));
  return [...lead, ...queue.filter((b) => !leadIds.has(b.id))];
}

/**
 * Still in the showcase: fewer than SHOWCASE_POSITIONS first-attempt positions
 * trained. Unknown totals (not loaded, failed) keep the canonical order.
 */
export function inShowcase(positionsTrained: number | null | undefined): boolean {
  return positionsTrained != null && positionsTrained < SHOWCASE_POSITIONS;
}
