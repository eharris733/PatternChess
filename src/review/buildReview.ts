import { getStockfish } from '../hooks/useStockfish';
import { parseGame } from '../services/pgnParserService';
import { fetchBook, isBookMove } from '../services/openingBookService';
import type { ReviewPly } from './reviewLogic';
import { winningChancesLost } from '../chess/winningChances';

/** Depth of the review's engine pass (same as the first-pass sync analysis). */
export const REVIEW_DEPTH = 12;
/** Book lookups cover the opening only (like the old review's prefetch). */
const BOOK_PLIES = 22;
/** A book move has at least this many games (MIN_MOVE_GAMES in openingDeviation.ts). */
const BOOK_MIN_GAMES = 3;

/**
 * Every ply of a game with the engine's view before and after it: one
 * depth-12 search per position, reported as it goes so the screen can show
 * progress. Book moves are marked so they never become questions.
 */
export async function buildReviewPlies(
  pgn: string,
  onProgress?: (done: number, total: number) => void,
  signal?: { cancelled: boolean },
): Promise<ReviewPly[]> {
  const positions = parseGame(pgn);
  const sf = await getStockfish();
  const book = await fetchBook(positions.slice(0, BOOK_PLIES).map((p) => p.fen)).catch(() => null);
  const evals: { scoreCp: number; bestMove: string }[] = [];
  for (let i = 0; i < positions.length; i++) {
    if (signal?.cancelled) throw new Error('cancelled');
    const ev = await sf.evaluatePositionFull(positions[i].fen, REVIEW_DEPTH);
    evals.push({ scoreCp: ev.scoreCp, bestMove: ev.bestMove });
    onProgress?.(i + 1, positions.length);
  }
  const plies: ReviewPly[] = [];
  for (let i = 0; i < positions.length - 1; i++) {
    const p = positions[i];
    if (!p.uciMove || !p.sanMove) continue;
    const bookPos = i < BOOK_PLIES ? book?.get(p.fen) : null;
    plies.push({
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
    });
  }
  return plies;
}

/**
 * "What would you play instead?": the player's move holds when it loses at
 * most 5% from the position (the drill accept rule), judged at depth 16.
 */
export async function judgeAlternative(fenAfterAlt: string, evalBefore: number): Promise<{ ok: boolean; lost: number }> {
  const sf = await getStockfish();
  const after = await sf.evaluatePositionFull(fenAfterAlt, 16);
  const lost = winningChancesLost(evalBefore, after.scoreCp);
  return { ok: lost <= 5, lost };
}
