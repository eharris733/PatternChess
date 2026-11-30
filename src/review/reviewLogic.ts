import { Chess } from 'chess.js';
import { winPercent, winningChancesLost } from '../chess/winningChances';

/**
 * The question-led game review: before any engine line, the player judges
 * five key moves ("Brilliant or blunder?"), then sees the verdicts and the
 * full review. Pure, so the iOS port (ios/PatternChess/Core/Review/) can
 * mirror it with copied tests. Ideas follow Lichess's analysis (winning
 * chances, accuracy), written fresh.
 */

/** The answer scale, best to worst (the question's buttons). */
export const REVIEW_CLASSES = ['brilliant', 'good', 'inaccuracy', 'mistake', 'blunder'] as const;
export type ReviewClass = (typeof REVIEW_CLASSES)[number];

export const REVIEW_CLASS_LABEL: Record<ReviewClass, string> = {
  brilliant: 'Brilliant',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

/** A brilliant move loses at most this much (essentially the engine's move). */
export const BRILLIANT_MAX_LOSS = 2;
/** …and isn't played from an already-won position (winning chances, mover's view). */
export const BRILLIANT_MAX_WIN_BEFORE = 85;
/** Positions this decided (|cp|) make poor questions. */
export const DECIDED_CP = 600;
export const KEY_MOVES = 5;
/** The first two moves each make poor questions (book or not). */
export const SKIP_OPENING_PLIES = 4;

/** One ply of the game with the engine's view of the positions around it. */
export interface ReviewPly {
  /** 0-based ply index (the move from position `index` to `index + 1`). */
  index: number;
  fenBefore: string;
  fenAfter: string;
  san: string;
  uci: string;
  mover: 'white' | 'black';
  /** Engine eval of fenBefore, side to move (= mover). */
  evalBefore: number;
  /** Engine eval of fenAfter, side to move (= opponent). */
  evalAfter: number;
  /** The engine's best move from fenBefore (UCI). */
  bestMove: string | null;
  /** A book move (skipped as a question). */
  book?: boolean;
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * A sacrifice: the moved piece (a minor or more) can be taken for less than
 * it's worth, counting what the move itself captured. Static, one exchange
 * deep — the engine (which must still like the move) does the rest.
 */
export function isSacrifice(fenBefore: string, uci: string): boolean {
  const chess = new Chess(fenBefore);
  let move;
  try {
    move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return false;
  }
  const moved = VALUE[move.promotion ?? move.piece];
  if (moved < 3) return false;
  const gained = move.captured ? VALUE[move.captured] : 0;
  const takers = chess.moves({ verbose: true }).filter((m) => m.to === move.to && m.captured);
  if (takers.length === 0) return false;
  const cheapest = Math.min(...takers.map((m) => VALUE[m.piece]));
  // Can we take back on that square after their cheapest capture?
  const reply = takers.find((m) => VALUE[m.piece] === cheapest)!;
  chess.move(reply);
  const recapture = chess.moves({ verbose: true }).some((m) => m.to === move.to && m.captured);
  const net = recapture ? moved - cheapest - gained : moved - gained;
  return net >= 2;
}

/** Winning chances lost by the move, from the mover's side (≥ 0 means it got worse). */
export function plyLoss(p: Pick<ReviewPly, 'evalBefore' | 'evalAfter'>): number {
  return winningChancesLost(p.evalBefore, p.evalAfter);
}

/** The verdict for a move. */
export function classifyReviewMove(p: ReviewPly): ReviewClass {
  const lost = plyLoss(p);
  if (lost >= 25) return 'blunder';
  if (lost >= 15) return 'mistake';
  if (lost >= 10) return 'inaccuracy';
  if (lost <= BRILLIANT_MAX_LOSS && winPercent(p.evalBefore) < BRILLIANT_MAX_WIN_BEFORE && isSacrifice(p.fenBefore, p.uci)) {
    return 'brilliant';
  }
  return 'good';
}

export type KeyMoveKind = 'yourMistake' | 'yourBest' | 'theirMiss' | 'critical';

export interface KeyMove {
  ply: ReviewPly;
  kind: KeyMoveKind;
  verdict: ReviewClass;
  /** Ask "What would you play instead?" after the verdict question. */
  askBetter: boolean;
}

/**
 * Five moves worth a question, in game order: up to two of the player's
 * worst, up to two of their best (a brilliant move, or punishing a mistake),
 * one opponent mistake they let go, then the biggest swings to fill. Book
 * moves, the first two moves each and decided positions are skipped.
 */
export function pickKeyMoves(plies: readonly ReviewPly[], userColor: 'white' | 'black'): KeyMove[] {
  const usable = plies.filter(
    (p) => !p.book && p.index >= SKIP_OPENING_PLIES && Math.abs(p.evalBefore) < DECIDED_CP,
  );
  const mine = usable.filter((p) => p.mover === userColor);
  const theirs = usable.filter((p) => p.mover !== userColor);
  const chosen = new Map<number, KeyMove>();
  const add = (p: ReviewPly, kind: KeyMoveKind) => {
    if (chosen.size >= KEY_MOVES || chosen.has(p.index)) return;
    const verdict = classifyReviewMove(p);
    const askBetter = p.mover === userColor && (verdict === 'mistake' || verdict === 'blunder' || verdict === 'inaccuracy');
    chosen.set(p.index, { ply: p, kind, verdict, askBetter });
  };

  const byLoss = (a: ReviewPly, b: ReviewPly) => plyLoss(b) - plyLoss(a);
  for (const p of [...mine].filter((p) => plyLoss(p) >= 10).sort(byLoss).slice(0, 2)) add(p, 'yourMistake');

  const brilliant = mine.filter((p) => classifyReviewMove(p) === 'brilliant');
  // Punished: the opponent's previous move lost ≥ 10 and yours kept it (< 3 lost).
  const punished = mine.filter((p) => {
    const prev = plies[p.index - 1];
    return prev && prev.mover !== userColor && plyLoss(prev) >= 10 && plyLoss(p) < 3;
  });
  let best = 0;
  for (const p of [...brilliant, ...punished]) {
    if (best >= 2) break;
    if (!chosen.has(p.index)) {
      add(p, 'yourBest');
      best++;
    }
  }

  // An opponent mistake you didn't punish (your reply lost ≥ 8 of what it offered).
  const missed = theirs
    .filter((p) => plyLoss(p) >= 15)
    .filter((p) => {
      const reply = plies[p.index + 1];
      return reply && plyLoss(reply) >= 8;
    })
    .sort(byLoss)[0];
  if (missed) add(missed, 'theirMiss');

  // Fill with the biggest swings (yours first), keeping some good moves in the mix.
  const swings = [...mine].sort((a, b) => Math.abs(plyLoss(b)) - Math.abs(plyLoss(a)));
  for (const p of swings) add(p, 'critical');
  for (const p of [...theirs].sort(byLoss)) add(p, 'critical');

  return [...chosen.values()].sort((a, b) => a.ply.index - b.ply.index);
}

/** 2 for the exact verdict, 1 for a neighbour on the scale, else 0. */
export function scoreAnswer(answer: ReviewClass, verdict: ReviewClass): number {
  const d = Math.abs(REVIEW_CLASSES.indexOf(answer) - REVIEW_CLASSES.indexOf(verdict));
  return d === 0 ? 2 : d === 1 ? 1 : 0;
}

/** Lichess-style move accuracy (0–100) from the win% the mover had and kept. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  const drop = Math.max(0, winBefore - winAfter);
  const acc = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

/**
 * A side's game accuracy: the mean of a volatility-weighted mean and the
 * harmonic mean of its move accuracies (the shape of Lichess's formula).
 */
export function gameAccuracy(plies: readonly ReviewPly[], side: 'white' | 'black'): number | null {
  const own = plies.filter((p) => p.mover === side);
  if (own.length === 0) return null;
  const accs = own.map((p) => moveAccuracy(winPercent(p.evalBefore), winPercent(-p.evalAfter)));
  // Weight each move by how volatile the game was around it.
  const wins = plies.map((p) => (p.mover === 'white' ? winPercent(p.evalBefore) : 100 - winPercent(p.evalBefore)));
  const windowSize = Math.max(2, Math.min(8, Math.floor(plies.length / 10)));
  const weights = own.map((p) => {
    const slice = wins.slice(Math.max(0, p.index - windowSize), p.index + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length);
    return Math.max(0.5, Math.min(12, sd));
  });
  const wsum = weights.reduce((a, b) => a + b, 0);
  const weighted = accs.reduce((a, b, i) => a + b * weights[i], 0) / wsum;
  const harmonic = accs.length / accs.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
  return (weighted + harmonic) / 2;
}

/** White's win% after each ply, for the eval graph (0 = Black winning, 100 = White). */
export function evalSeries(plies: readonly ReviewPly[]): number[] {
  return plies.map((p) => {
    const afterForMover = 100 - winPercent(p.evalAfter);
    return p.mover === 'white' ? afterForMover : 100 - afterForMover;
  });
}
