import { Chess } from 'chess.js';
import { halfmoveClock, pieceCounts, totalPieces, type PieceCounts } from './material';

// Adjudication rules for endgame play-outs vs the engine. Pure — engine calls
// and board state live in the play-out stores; this module only judges.
//
// All win-percent inputs are from the USER's perspective (via winPercent +
// cpForColor), regardless of whose turn it is.

export type PlayoutTarget = 'win' | 'draw';

export type TerminalKind =
  | 'checkmate-by-user'
  | 'checkmate-by-opponent'
  | 'stalemate'
  | 'draw-rule';

/** Consecutive qualifying user moves required for an early adjudicated success (hold mode). */
export const HOLD_MOVES = 10;

/**
 * How a play-out can end successfully.
 * - `hold`: the training-queue drill — hold the deserved result for
 *   `holdMoves` consecutive user moves and the point is adjudicated yours.
 * - `finish`: the Endgames tab — play to the end. A win target succeeds only
 *   on checkmate (the bot never resigns, `resignationAllowed`); a draw target
 *   on checkmate, a draw by rule, the engine resigning (`engineResigns`) or
 *   the engine "accepting" the draw (`engineAcceptsDraw`).
 * The fail rule is identical in both modes: a negative score after your move.
 */
export type AdjudicationRules =
  | { mode: 'hold'; holdMoves: number }
  | {
      mode: 'finish';
      /** A non-terminal move fails below this win % (default `FAIL_BELOW_PCT`). */
      failBelowPct?: number;
      /** How level counts as level when the engine accepts a draw (default `DRAW_ACCEPT_CP`). */
      drawAcceptCp?: number;
    };
export const HOLD_RULES: AdjudicationRules = { mode: 'hold', holdMoves: HOLD_MOVES };
export const FINISH_RULES: AdjudicationRules = { mode: 'finish' };
/**
 * A practice hold (Philidor, the opposition) starts level and the side holding
 * reads slightly worse all the way, so "a negative score fails" would fail
 * every good move. It fails once the position is really going (about -1.7).
 */
export const PRACTICE_HOLD_RULES: AdjudicationRules = { mode: 'finish', failBelowPct: 35, drawAcceptCp: 60 };

// Every play-out starts from a position where the user was better (over +1,
// see `isTrainableScenario`). The one fail rule: after the user's move the
// score must not be negative for them. Win % 50 is an eval of exactly 0.
export const FAIL_BELOW_PCT = 50;
/** A position already below 0 before the move fails only on a drop this big. */
const ALREADY_BELOW_DROP_PCT = 5;
// Hold streaks: a win target counts a move as "held" while it stays clearly
// winning; a draw target while it stays at 0 or better.
export const WIN_HOLD_PCT = 75; // matches classifyGameState's missedWin band
const DRAW_HOLD_PCT = FAIL_BELOW_PCT;

// "Engine accepts the draw" (finish mode, draw target): the position is
// dead-level at a depth that means something, and nobody has made progress
// (no pawn move or capture) for a while.
export const DRAW_ACCEPT_CP = 30;
export const DRAW_ACCEPT_MIN_DEPTH = 18;
/** Plies on the halfmove clock — 8 quiet moves each side. */
export const DRAW_ACCEPT_QUIET_PLIES = 16;

/**
 * A win that slipped to a dead-level position (walkthrough F8): after this
 * many user moves within `DEAD_LEVEL_CP` of 0 the play-out ends as a draw,
 * naming the move the win went at. Without it a Win-it shuffles on forever.
 */
export const DEAD_LEVEL_MOVES = 8;
export const DEAD_LEVEL_CP = 50;

/** Eval (user perspective, cp) at which the progress cue says the engine would resign. */
export const RESIGN_CP = 1000;

/**
 * Game-over detection straight from chess.js — checked BEFORE any engine call,
 * because parseEvalCp returns an ambiguous 0 at terminal positions.
 * `userColor` disambiguates who delivered a checkmate (the side to move in a
 * mated position is the loser). chess.js built from a bare FEN has no move
 * history, so threefold repetition is passed in by the caller (`repetitions`
 * = how many times this position has now occurred).
 */
export function terminalState(
  fen: string,
  userColor: 'white' | 'black',
  repetitions = 1,
): TerminalKind | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  if (chess.isCheckmate()) {
    const matedColor = chess.turn() === 'w' ? 'white' : 'black';
    return matedColor === userColor ? 'checkmate-by-opponent' : 'checkmate-by-user';
  }
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isDraw()) return 'draw-rule'; // 50-move, insufficient material
  if (repetitions >= 3) return 'draw-rule'; // threefold, tracked by the store
  return null;
}

/**
 * Why a play-out can't start from `fen` with the user playing `userColor`:
 * the FEN doesn't parse, the game is already over (no legal moves or a draw
 * by rule), or it is the opponent's move. A start position must have the user
 * to move with at least one legal move, otherwise the board would sit dead.
 */
export type PlayoutStartProblem = 'invalid-fen' | 'game-over' | 'wrong-side';

export function playoutStartProblem(
  fen: string,
  userColor: 'white' | 'black',
): PlayoutStartProblem | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return 'invalid-fen';
  }
  if (chess.isGameOver()) return 'game-over';
  if ((chess.turn() === 'w' ? 'white' : 'black') !== userColor) return 'wrong-side';
  return null;
}

/** Whether a terminal position achieves the target result for the user. */
export function judgeTerminal(
  terminal: TerminalKind,
  target: PlayoutTarget,
): 'success' | 'fail' {
  switch (terminal) {
    case 'checkmate-by-user':
      // Over-delivering on a draw target is fine.
      return 'success';
    case 'checkmate-by-opponent':
      return 'fail';
    case 'stalemate':
    case 'draw-rule':
      return target === 'draw' ? 'success' : 'fail';
  }
}

export interface JudgeMoveInput {
  target: PlayoutTarget;
  /**
   * User win % before the move, when known. Only matters for a start that
   * was already negative (old queue items): there a move fails only when it
   * makes things clearly worse.
   */
  userWinPctBefore?: number | null;
  /** User win % after the move (from the resulting position). */
  userWinPctAfter: number;
  /**
   * The move the hint showed or the reference search's best move. It never
   * fails: a shorter search one ply further can see the horizon differently.
   */
  recommended: boolean;
  heldStreak: number;
  rules: AdjudicationRules;
}

export interface JudgeMoveResult {
  verdict: 'ok' | 'fail' | 'adjudicated-success';
  heldStreak: number;
}

/**
 * Judge one (non-terminal) user move. Any negative score for the user fails
 * at once, for both targets, with no second look: the start was over +1, so a
 * negative score means the advantage really went. A move that didn't fail
 * extends the hold streak when it holds the target's bar; in hold mode
 * `holdMoves` in a row adjudicate a success (in finish mode the streak is only
 * a progress meter).
 */
export function judgeUserMove(input: JudgeMoveInput): JudgeMoveResult {
  const { target, userWinPctBefore, userWinPctAfter, recommended, heldStreak, rules } = input;
  const failBelow = (rules.mode === 'finish' && rules.failBelowPct) || FAIL_BELOW_PCT;
  const alreadyBelow = userWinPctBefore != null && userWinPctBefore < failBelow;
  const madeWorse = !alreadyBelow || userWinPctBefore - userWinPctAfter >= ALREADY_BELOW_DROP_PCT;
  if (!recommended && userWinPctAfter < failBelow && madeWorse) {
    return { verdict: 'fail', heldStreak: 0 };
  }
  const holdPct = target === 'win' ? WIN_HOLD_PCT : DRAW_HOLD_PCT;
  const nextStreak = userWinPctAfter >= holdPct ? heldStreak + 1 : 0;
  if (rules.mode === 'hold' && nextStreak >= rules.holdMoves) {
    return { verdict: 'adjudicated-success', heldStreak: nextStreak };
  }
  return { verdict: 'ok', heldStreak: nextStreak };
}

/**
 * Whether the opponent may resign the play-out (`engineResigns`). Hold mode
 * (the training queue) and draw targets keep it; a win on the Endgames tab is
 * played to checkmate (2026-12-16).
 */
export function resignationAllowed(rules: AdjudicationRules, target: PlayoutTarget): boolean {
  return rules.mode === 'hold' || target === 'draw';
}

/** Depth at which a resigning score counts (a mate score always does). */
export const RESIGN_MIN_DEPTH = 16;

export interface ResignInput {
  /** Raw side-to-move score after the user's move (the opponent to move). */
  scoreCp: number;
  depth: number | null;
}

/**
 * The engine resigns: after the user's move it sees itself at least
 * `RESIGN_CP` down at a depth that means something, or getting mated. That is
 * a success for either target (a draw target that turned into a win is fine).
 */
export function engineResigns(input: ResignInput): boolean {
  const userCp = -input.scoreCp;
  if (userCp >= 9000) return true; // parseEvalCp maps mate to ±(10000 − N)
  return userCp >= RESIGN_CP && (input.depth ?? 0) >= RESIGN_MIN_DEPTH;
}

function singlePiece(c: PieceCounts): 'n' | 'b' | 'r' | 'q' | null {
  if (totalPieces(c) !== 1 || c.p !== 0) return null;
  if (c.n) return 'n';
  if (c.b) return 'b';
  if (c.r) return 'r';
  return 'q';
}

/**
 * Pawnless, one piece each, and the pair is a textbook draw: R/R, Q/Q, B/B,
 * N/N, B/N. Rook vs minor is deliberately NOT here — Philidor is not a free
 * draw and the engine should have to fail to make progress first.
 */
export function trivialDrawMaterial(fen: string): boolean {
  const { white, black } = pieceCounts(fen);
  const w = singlePiece(white);
  const b = singlePiece(black);
  if (!w || !b) return false;
  if (w === b) return true;
  return (w === 'b' && b === 'n') || (w === 'n' && b === 'b');
}

export interface DrawAcceptInput {
  /** Position after the user's move (opponent to move). */
  fen: string;
  /** Raw side-to-move score in cp; only the magnitude matters. */
  scoreCp: number;
  depth: number | null;
  /** Defaults to `DRAW_ACCEPT_CP`. */
  acceptCp?: number;
}

/**
 * Finish-mode draw target: the engine concedes the half point when the
 * position is dead-level at depth and no progress has been made for
 * `DRAW_ACCEPT_QUIET_PLIES` plies, or when the material is a textbook draw.
 */
export function engineAcceptsDraw(input: DrawAcceptInput): boolean {
  if (trivialDrawMaterial(input.fen)) return true;
  const quiet = halfmoveClock(input.fen) >= DRAW_ACCEPT_QUIET_PLIES;
  const level = Math.abs(input.scoreCp) <= (input.acceptCp ?? DRAW_ACCEPT_CP);
  const deep = (input.depth ?? 0) >= DRAW_ACCEPT_MIN_DEPTH;
  return quiet && level && deep;
}
