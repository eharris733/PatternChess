import { Chess } from 'chess.js';
import { getStockfish } from '../hooks/useStockfish';
import { parseGame } from '../services/pgnParserService';
import { fetchBook, isBookMove } from '../services/openingBookService';
import type { PositionEval } from '../stockfish/stockfishWorkerClient';
import { isRecapture, judgeBetter, needsSecondBest, plyLoss, type BetterJudgement, type ReviewPly } from './reviewLogic';
import { winningChancesLost } from '../chess/winningChances';

/** Depth of the review's engine pass (same as the first-pass sync analysis). */
export const REVIEW_DEPTH = 12;
/** Depth of the analysis board's on-demand engine. */
export const EXPLORE_DEPTH = 14;
/** Book lookups cover the opening only (like the old review's prefetch). */
const BOOK_PLIES = 22;
/** A book move has at least this many games (MIN_MOVE_GAMES in openingDeviation.ts). */
const BOOK_MIN_GAMES = 3;
/** Engine lines kept per position (saved to training as solution_line). */
const PV_MOVES = 10;

/** Every legal move from `fen` (UCI) but `except`. */
function otherMoves(fen: string, except: string): string[] {
  return new Chess(fen)
    .moves({ verbose: true })
    .map((m) => m.from + m.to + (m.promotion ?? ''))
    .filter((u) => u !== except);
}

/**
 * Every ply of a game with the engine's view before and after it: one
 * depth-12 search per position, then a second-best search (`go searchmoves`
 * without the best move) where the player found the engine's move, for the
 * Great verdict. Reported as it goes so the screen can show progress. Book
 * moves are marked so they never become questions.
 */
export async function buildReviewPlies(
  pgn: string,
  onProgress?: (done: number, total: number) => void,
  signal?: { cancelled: boolean },
): Promise<ReviewPly[]> {
  const positions = parseGame(pgn);
  const sf = await getStockfish();
  const book = await fetchBook(positions.slice(0, BOOK_PLIES).map((p) => p.fen)).catch(() => null);
  const evals: PositionEval[] = [];
  // The second-best pass is unknown until the first is done: estimate it as a third.
  let total = positions.length + Math.ceil(positions.length / 3);
  for (let i = 0; i < positions.length; i++) {
    if (signal?.cancelled) throw new Error('cancelled');
    evals.push(await sf.evaluatePositionFull(positions[i].fen, REVIEW_DEPTH, PV_MOVES));
    onProgress?.(i + 1, total);
  }
  const plies: ReviewPly[] = [];
  for (let i = 0; i < positions.length - 1; i++) {
    const p = positions[i];
    if (!p.uciMove || !p.sanMove) continue;
    const bookPos = i < BOOK_PLIES ? book?.get(p.fen) : null;
    const prev = plies[plies.length - 1];
    const ply: ReviewPly = {
      index: i,
      fenBefore: p.fen,
      fenAfter: positions[i + 1].fen,
      san: p.sanMove,
      uci: p.uciMove,
      mover: p.sideToMove,
      evalBefore: evals[i].scoreCp,
      evalAfter: evals[i + 1].scoreCp,
      bestMove: evals[i].bestMove || null,
      book: bookPos ? isBookMove(bookPos, p.uciMove, BOOK_MIN_GAMES) : false,
      pv: evals[i].principalVariation,
      replyPv: evals[i + 1].principalVariation,
    };
    ply.recapture = prev?.index === i - 1 && isRecapture(prev, ply);
    plies.push(ply);
  }
  const second = plies.filter(needsSecondBest);
  total = positions.length + second.length;
  for (let k = 0; k < second.length; k++) {
    if (signal?.cancelled) throw new Error('cancelled');
    const p = second[k];
    const ev = await sf.evaluateSearchMoves(p.fenBefore, REVIEW_DEPTH, otherMoves(p.fenBefore, p.uci), 1);
    p.secondBestEval = ev.scoreCp;
    onProgress?.(positions.length + k + 1, total);
  }
  return plies;
}

/**
 * "What would you play instead?": the engine's move and the move played are
 * judged from the review's own numbers; anything else is searched at depth
 * 16 and holds within 5% of the position (the drill accept rule).
 */
export async function judgeAlternative(ply: ReviewPly, altUci: string, fenAfterAlt: string): Promise<BetterJudgement> {
  let altLoss = 0;
  if (altUci !== ply.uci && altUci !== ply.bestMove) {
    const sf = await getStockfish();
    const after = await sf.evaluatePositionFull(fenAfterAlt, 16);
    altLoss = winningChancesLost(ply.evalBefore, after.scoreCp);
  }
  return judgeBetter({ playedUci: ply.uci, bestUci: ply.bestMove, altUci, playedLoss: plyLoss(ply), altLoss });
}

const nodeEvals = new Map<string, PositionEval>();

/** Cached cheap read of the analysis board's cache (null until searched). */
export function cachedNodeEval(fen: string): PositionEval | null {
  return nodeEvals.get(fen) ?? null;
}

/** The analysis board's engine: depth 14, cached by FEN for the session. */
export async function evaluateNode(fen: string): Promise<PositionEval> {
  const hit = nodeEvals.get(fen);
  if (hit) return hit;
  const sf = await getStockfish();
  const ev = await sf.evaluatePositionFull(fen, EXPLORE_DEPTH, 8);
  nodeEvals.set(fen, ev);
  return ev;
}
