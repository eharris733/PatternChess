import { Chess, type Square } from 'chess.js';
import { inaccuracyThresholdPercent, winPercent, winningChancesLost } from '../chess/winningChances';
import { derivePhase } from '../models/blunder';

/**
 * The question-led game review: before any engine line, the player judges
 * five key moves ("Brilliant or blunder?"), then sees the verdicts and the
 * full review. Pure, so the iOS port (ios/PatternChess/Core/Review/) can
 * mirror it with copied tests. Ideas follow Lichess's analysis (winning
 * chances, accuracy) and chess.com's Brilliant/Great labels, written fresh.
 */

/** The answer scale, best to worst (the question's buttons). */
export const REVIEW_CLASSES = ['brilliant', 'great', 'good', 'inaccuracy', 'mistake', 'blunder'] as const;
export type ReviewClass = (typeof REVIEW_CLASSES)[number];

export const REVIEW_CLASS_LABEL: Record<ReviewClass, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

/** Answers that mean "I'd play something else" (they ask for the alternative). */
export const BAD_CLASSES: readonly ReviewClass[] = ['inaccuracy', 'mistake', 'blunder'];

/** A brilliant move is the engine's move, or loses at most this much. */
export const BRILLIANT_MAX_LOSS = 5;
/** …isn't played from an already-won position (the mover's winning chances)… */
export const BRILLIANT_MAX_WIN_BEFORE = 90;
/**
 * …nor when the mover is already +3 or better (2026-12-30 audit, row 3.10:
 * 30 brilliants in 55 games, most of them in won positions). The server
 * drops stored ones past it too (brilliancies.list).
 */
export const BRILLIANT_MAX_EVAL_BEFORE_CP = 300;
/** …doesn't leave the mover clearly worse… */
export const BRILLIANT_MIN_WIN_AFTER = 35;
/** …and gives up at least this much material (pawns, by exchange; on its square or a piece it leaves hanging). */
export const BRILLIANT_MIN_SACRIFICE = 2;
/** An only move (Great) that gives up at least this much is brilliant too. */
export const BRILLIANT_MIN_ONLY_MOVE_SACRIFICE = 1;
/** Within this much of the best, a good move is "one of the best moves" (Excellent). */
export const EXCELLENT_MAX_LOSS = 2;
/** Great = the only good move: the next-best move loses at least this much. */
export const GREAT_MIN_GAP = 10;
/** …in a position that isn't already lost. */
export const GREAT_MIN_WIN_BEFORE = 25;
/** Positions past this (|cp|) don't get the second-best search. */
export const SECOND_BEST_MAX_CP = 2000;
/** Positions this decided (|cp|) make poor questions. */
export const DECIDED_CP = 600;
export const KEY_MOVES = 5;
/** The first two moves each make poor questions (book or not). */
export const SKIP_OPENING_PLIES = 4;
/** "What would you play instead?" holds within this much of the best (the drill accept rule). */
export const ALTERNATIVE_OK_LOSS = 5;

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
  /** Engine eval of fenBefore with the best move excluded (mover's view), when searched. */
  secondBestEval?: number | null;
  /** Takes back on the square the opponent just captured on (never Great). */
  recapture?: boolean;
  /** The engine's line from fenBefore (UCI), for saving to training. */
  pv?: string[];
  /** The engine's line from fenAfter: the reply to the played move. */
  replyPv?: string[];
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** Attacker order for the exchange: the king goes last. */
const ATTACKER_ORDER: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/**
 * Static exchange evaluation: what the side to move wins by capturing on
 * `square` with its least valuable piece each time, either side free to stop.
 * Legal moves only, so pins, checks and the king's own safety count.
 */
export function seeGain(fen: string, square: string): number {
  const chess = new Chess(fen);
  const target = chess.get(square as Square);
  if (!target) return 0;
  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.to === square && m.captured && !m.flags.includes('e'));
  if (captures.length === 0) return 0;
  // Least valuable attacker; ties go to the lower square name (the iOS port does the same).
  const rank = (m: (typeof captures)[number]) => ATTACKER_ORDER[m.piece];
  const lva = captures.reduce((a, b) => (rank(b) < rank(a) || (rank(b) === rank(a) && b.from < a.from) ? b : a));
  chess.move({ from: lva.from, to: lva.to, promotion: lva.promotion ? 'q' : undefined });
  return Math.max(0, VALUE[target.type] - seeGain(chess.fen(), square));
}

/** `fen` with the other side to move (en passant cleared), or null when chess.js refuses it. */
function flipTurn(fen: string): Chess | null {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    return new Chess(parts.join(' '));
  } catch {
    return null;
  }
}

const sacrificeCache = new Map<string, number>();

/**
 * Material the move gives up (pawns): the larger of what the opponent wins on
 * the move's own square by a full exchange and what they win on a square the
 * move newly leaves hanging (a defender walking away, a pinned piece left
 * behind), less what the move captured or promoted to.
 */
export function materialSacrificed(fenBefore: string, uci: string): number {
  const key = `${fenBefore}|${uci}`;
  const cached = sacrificeCache.get(key);
  if (cached != null) return cached;
  const chess = new Chess(fenBefore);
  let move;
  try {
    move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return 0;
  }
  const gained = (move.captured ? VALUE[move.captured] : 0) + (move.promotion ? VALUE[move.promotion] - 1 : 0);
  const after = chess.fen();
  let lost = seeGain(after, move.to);
  // Squares of the mover's pieces the opponent can now capture on.
  const targets = new Set(
    chess
      .moves({ verbose: true })
      .filter((m) => m.captured && m.to !== move.to && !m.flags.includes('e'))
      .map((m) => m.to),
  );
  if (targets.size > 0) {
    const before = flipTurn(fenBefore);
    for (const sq of targets) {
      const was = before ? seeGain(before.fen(), sq) : 0;
      lost = Math.max(lost, seeGain(after, sq) - was);
    }
  }
  const result = lost - gained;
  if (sacrificeCache.size > 2000) sacrificeCache.clear();
  sacrificeCache.set(key, result);
  return result;
}

/** A real sacrifice: the exchange on the square costs at least a minor piece for a pawn. */
export function isSacrifice(fenBefore: string, uci: string): boolean {
  return materialSacrificed(fenBefore, uci) >= BRILLIANT_MIN_SACRIFICE;
}

/** Board squares from a FEN: square → piece letter. */
function pieceAt(fen: string, square: string): string | null {
  const rows = (fen.split(' ')[0] ?? '').split('/');
  const rank = 8 - Number(square[1]);
  const file = square.charCodeAt(0) - 97;
  let f = 0;
  for (const ch of rows[rank] ?? '') {
    if (/\d/.test(ch)) {
      f += Number(ch);
      continue;
    }
    if (f === file) return ch;
    f++;
  }
  return null;
}

/** Both moves capture, on the same square (the second takes back). */
export function isRecapture(prev: Pick<ReviewPly, 'fenBefore' | 'uci'> | undefined, p: Pick<ReviewPly, 'fenBefore' | 'uci'>): boolean {
  if (!prev) return false;
  const square = p.uci.slice(2, 4);
  return prev.uci.slice(2, 4) === square && pieceAt(prev.fenBefore, square) != null && pieceAt(p.fenBefore, square) != null;
}

function playedBest(p: Pick<ReviewPly, 'uci' | 'bestMove'>): boolean {
  return p.bestMove != null && p.bestMove.toLowerCase() === p.uci.toLowerCase();
}

/**
 * Worth the second-best search (`go searchmoves` without the best move): the
 * player found the engine's move, not a book move or a take-back, with a
 * real choice and nothing decided yet.
 */
export function needsSecondBest(p: ReviewPly): boolean {
  if (p.book || p.index < SKIP_OPENING_PLIES || !playedBest(p) || p.recapture) return false;
  if (Math.abs(p.evalBefore) >= SECOND_BEST_MAX_CP) return false;
  return new Chess(p.fenBefore).moves().length >= 2;
}

/** Winning chances lost by the move, from the mover's side (≥ 0 means it got worse). */
export function plyLoss(p: Pick<ReviewPly, 'evalBefore' | 'evalAfter'>): number {
  return winningChancesLost(p.evalBefore, p.evalAfter);
}

/**
 * Brilliant: the engine's move (or within 5%) that gives up material, from a
 * position that wasn't already won, without leaving the mover clearly worse.
 * Two pawns' worth is enough on its own; an only move (Great) needs one.
 */
export function isBrilliant(p: ReviewPly): boolean {
  if (!playedBest(p) && plyLoss(p) > BRILLIANT_MAX_LOSS) return false;
  if (p.evalBefore >= BRILLIANT_MAX_EVAL_BEFORE_CP || winPercent(p.evalBefore) >= BRILLIANT_MAX_WIN_BEFORE) return false;
  if (winPercent(-p.evalAfter) < BRILLIANT_MIN_WIN_AFTER) return false;
  const sac = materialSacrificed(p.fenBefore, p.uci);
  if (sac >= BRILLIANT_MIN_SACRIFICE) return true;
  return sac >= BRILLIANT_MIN_ONLY_MOVE_SACRIFICE && isGreat(p);
}

/** Great: the engine's move, and every other move loses at least 10% (the only good move). */
export function isGreat(p: ReviewPly): boolean {
  if (!playedBest(p) || p.recapture || p.secondBestEval == null) return false;
  const before = winPercent(p.evalBefore);
  return before >= GREAT_MIN_WIN_BEFORE && before - winPercent(p.secondBestEval) >= GREAT_MIN_GAP;
}

/** The verdict for a move. */
export function classifyReviewMove(p: ReviewPly): ReviewClass {
  const lost = plyLoss(p);
  if (lost >= 25) return 'blunder';
  if (lost >= 15) return 'mistake';
  if (lost >= 10) return 'inaccuracy';
  if (isBrilliant(p)) return 'brilliant';
  if (isGreat(p)) return 'great';
  return 'good';
}

export type KeyMoveKind = 'yourMistake' | 'yourBest' | 'theirMiss' | 'critical';

export interface KeyMove {
  ply: ReviewPly;
  kind: KeyMoveKind;
  verdict: ReviewClass;
  /** The player's own move. */
  mine: boolean;
}

export interface PickOptions {
  /** Ask only about the player's moves (bot games: the bot's moves don't matter). */
  onlyMine?: boolean;
}

/**
 * Five moves worth a question, in game order: up to two of the player's
 * worst (three against a bot), up to two of their best (brilliant, great, or
 * punishing a mistake), one opponent mistake they let go, then the biggest
 * swings to fill. Book moves, the first two moves each and decided positions
 * are skipped. With `onlyMine`, the opponent's moves are never asked.
 */
export function pickKeyMoves(plies: readonly ReviewPly[], userColor: 'white' | 'black', opts: PickOptions = {}): KeyMove[] {
  const usable = plies.filter(
    (p) => !p.book && p.index >= SKIP_OPENING_PLIES && Math.abs(p.evalBefore) < DECIDED_CP,
  );
  const mine = usable.filter((p) => p.mover === userColor);
  const theirs = opts.onlyMine ? [] : usable.filter((p) => p.mover !== userColor);
  const chosen = new Map<number, KeyMove>();
  const add = (p: ReviewPly, kind: KeyMoveKind) => {
    if (chosen.size >= KEY_MOVES || chosen.has(p.index)) return;
    chosen.set(p.index, { ply: p, kind, verdict: classifyReviewMove(p), mine: p.mover === userColor });
  };

  const byLoss = (a: ReviewPly, b: ReviewPly) => plyLoss(b) - plyLoss(a);
  const mistakeSlots = opts.onlyMine ? 3 : 2;
  for (const p of [...mine].filter((p) => plyLoss(p) >= 10).sort(byLoss).slice(0, mistakeSlots)) add(p, 'yourMistake');

  const brilliant = mine.filter((p) => classifyReviewMove(p) === 'brilliant');
  const great = mine.filter((p) => classifyReviewMove(p) === 'great');
  // Punished: the opponent's previous move lost ≥ 10 and yours kept it (< 3 lost).
  const punished = mine.filter((p) => {
    const prev = plies[p.index - 1];
    return prev && prev.mover !== userColor && plyLoss(prev) >= 10 && plyLoss(p) < 3;
  });
  let best = 0;
  for (const p of [...brilliant, ...great, ...punished]) {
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

/**
 * Ask "What would you play instead?" exactly when it's the player's own move
 * and they called it an inaccuracy, mistake or blunder (whatever the engine says).
 */
export function asksForAlternative(key: Pick<KeyMove, 'mine'>, answer: ReviewClass): boolean {
  return key.mine && BAD_CLASSES.includes(answer);
}

/** 2 for the exact verdict, 1 for a neighbour on the scale, else 0. */
export function scoreAnswer(answer: ReviewClass, verdict: ReviewClass): number {
  const d = Math.abs(REVIEW_CLASSES.indexOf(answer) - REVIEW_CLASSES.indexOf(verdict));
  return d === 0 ? 2 : d === 1 ? 1 : 0;
}

export type BetterOutcome = 'same' | 'best' | 'holds' | 'better' | 'worse';

export interface BetterJudgement {
  outcome: BetterOutcome;
  /** The alternative holds (within 5% of the best), or is the move played when that was fine. */
  ok: boolean;
  /** The move actually played was fine (under the inaccuracy line). */
  originalFine: boolean;
  playedLoss: number;
  altLoss: number;
}

/**
 * Judge "what would you play instead?" honestly: the engine's move and the
 * move played are known exactly; anything else holds within 5%.
 */
export function judgeBetter(args: {
  playedUci: string;
  bestUci: string | null;
  altUci: string;
  playedLoss: number;
  /** Winning chances the alternative loses (ignored for the played or best move). */
  altLoss: number;
}): BetterJudgement {
  const { playedUci, bestUci, altUci, playedLoss } = args;
  const originalFine = playedLoss < inaccuracyThresholdPercent;
  if (altUci === playedUci) return { outcome: 'same', ok: originalFine, originalFine, playedLoss, altLoss: playedLoss };
  if (bestUci && altUci === bestUci) return { outcome: 'best', ok: true, originalFine, playedLoss, altLoss: 0 };
  const altLoss = Math.max(0, args.altLoss);
  if (altLoss <= ALTERNATIVE_OK_LOSS) return { outcome: 'holds', ok: true, originalFine, playedLoss, altLoss };
  if (altLoss < playedLoss - 3) return { outcome: 'better', ok: false, originalFine, playedLoss, altLoss };
  return { outcome: 'worse', ok: false, originalFine, playedLoss, altLoss };
}

/** The sentence for a judgement (SAN of the alternative and of the move played). */
export function betterMessage(j: BetterJudgement, altSan: string, playedSan: string): string {
  if (j.outcome === 'same') {
    return j.originalFine
      ? `${altSan} is the move you played, and it was fine.`
      : `${altSan} is the move you played, and it was the problem.`;
  }
  const lead = j.originalFine ? `${playedSan} was fine. ` : '';
  switch (j.outcome) {
    case 'best':
      return `${lead}${altSan} is the engine's move.`;
    case 'holds':
      return `${lead}${altSan} is also one of the best moves.`;
    case 'better':
      return `${lead}${altSan} is better than ${playedSan}, but the engine finds a stronger move.`;
    default:
      return j.originalFine ? `${lead}${altSan} would be a mistake here.` : `${altSan} doesn't fix it either.`;
  }
}

/** Where the mover stands, from their winning chances. */
export type Standing = 'winning' | 'better' | 'equal' | 'worse' | 'losing';

export function standing(winPct: number): Standing {
  if (winPct >= 75) return 'winning';
  if (winPct >= 58) return 'better';
  if (winPct > 42) return 'equal';
  if (winPct > 25) return 'worse';
  return 'losing';
}

const STANDING_RANK: Record<Standing, number> = { losing: 0, worse: 1, equal: 2, better: 3, winning: 4 };
const STANDING_A: Record<Standing, string> = {
  winning: 'a winning position',
  better: 'a better position',
  equal: 'an equal position',
  worse: 'a worse position',
  losing: 'a losing position',
};
const STANDING_ONE: Record<Standing, string> = {
  winning: 'a winning one',
  better: 'a better one',
  equal: 'an equal one',
  worse: 'a worse one',
  losing: 'a losing one',
};

/** What a bad move did, in game terms (no percentages). */
function damageLine(before: Standing, after: Standing, mine: boolean): string {
  if (before === after || STANDING_RANK[after] > STANDING_RANK[before]) {
    if (before === 'winning' || before === 'better') return 'This gave up part of the advantage.';
    if (before === 'equal') return 'This handed the opponent the easier game.';
    return 'This made a difficult position worse.';
  }
  if (before === 'winning' && after === 'equal') return 'This threw away the win.';
  if (before === 'better' && after === 'equal') return mine ? 'This let your opponent back in.' : 'This let you back in.';
  if (before === 'winning' && after === 'better') return 'This let much of the advantage slip.';
  return `This turned ${STANDING_A[before]} into ${STANDING_ONE[after]}.`;
}

/** The ending of "This was the only move to …", from where the mover stood. */
function onlyMoveGoal(before: Standing): string {
  if (before === 'winning' || before === 'better') return 'keep the advantage';
  if (before === 'equal') return 'keep the balance';
  return 'stay in the game';
}

/**
 * The reveal's explanation line under the verdict, in plain words: what the
 * move did to the game, and the engine's move when it wasn't played.
 * `mine` = the player's own move (only changes "your opponent" / "you").
 */
export function revealLine(p: ReviewPly, verdict: ReviewClass, bestSan: string | null, mine = true): string {
  const lost = plyLoss(p);
  const best = playedBest(p);
  const other = bestSan && p.bestMove && !best ? bestSan : null;
  switch (verdict) {
    case 'brilliant':
      return best ? 'Brilliant. A real sacrifice, and the best move.' : 'Brilliant. A real sacrifice, and one of the best moves.';
    case 'great':
      return `This was the only move to ${onlyMoveGoal(standing(winPercent(p.evalBefore)))}.`;
    case 'good':
      if (best) return 'This was the best move in the position.';
      if (lost <= EXCELLENT_MAX_LOSS) return 'One of the best moves.';
      return other ? `A solid move. The engine preferred ${other}.` : 'A solid move.';
    default: {
      const line = damageLine(standing(winPercent(p.evalBefore)), standing(winPercent(-p.evalAfter)), mine);
      return other ? `${line} ${other} was the move.` : line;
    }
  }
}

/**
 * The quality chip for a move: the six review classes, with a good move
 * split into Best (the engine's move) and Excellent (within 2%).
 */
export function moveQualityLabel(p: ReviewPly, verdict: ReviewClass): string {
  if (verdict !== 'good') return REVIEW_CLASS_LABEL[verdict];
  if (playedBest(p)) return 'Best';
  if (plyLoss(p) <= EXCELLENT_MAX_LOSS) return 'Excellent';
  return 'Good';
}

/**
 * "+1.2 → +0.9": the engine's eval before and after the move, from White's
 * side. A move that ends the game says so: "#1 → Checkmate", "+3.1 → Stalemate".
 */
export function evalChangeText(p: Pick<ReviewPly, 'evalBefore' | 'evalAfter' | 'mover'> & { fenAfter?: string }): string {
  const other = p.mover === 'white' ? 'black' : 'white';
  const over = p.fenAfter ? terminalState(p.fenAfter) : null;
  const after = over === 'checkmate' ? 'Checkmate' : over === 'stalemate' ? 'Stalemate' : formatEval(p.evalAfter, other);
  return `${formatEval(p.evalBefore, p.mover)} → ${after}`;
}

/** A position worth saving to training: the player's move, and the engine preferred another. */
export function canSaveToTraining(p: ReviewPly, userColor: 'white' | 'black'): boolean {
  return p.mover === userColor && !!p.bestMove && p.bestMove !== p.uci;
}

/** A `blunders.insert` row (kind 'tactic') for a move of the game; the web adds motifs. */
export interface ReviewTrainingRow {
  game_id: string;
  fen: string;
  move_number: number;
  played_move: string;
  correct_moves: { move: string; eval: number }[];
  eval_before: number;
  eval_after: number;
  eval_swing: number;
  side_to_move: 'white' | 'black';
  phase: 'opening' | 'middlegame' | 'endgame';
  kind: 'tactic';
  solution_line: { pv: string[]; playedPv: string[]; v: 1 };
  analysis_depth: number;
  /** Set for a move under the inaccuracy line, so the deepening pass (10% retire bar) keeps it. */
  deepened_at?: string;
}

/** Full-move number from a FEN. */
export function fenMoveNumber(fen: string): number {
  return Number(fen.split(' ')[5]) || 1;
}

/** The training row for the position before `p` (the player's move); the best move is the answer. */
export function trainingRowForPly(p: ReviewPly, gameId: string, depth: number, nowIso: string): ReviewTrainingRow {
  const moveNumber = fenMoveNumber(p.fenBefore);
  const lost = plyLoss(p);
  const best = p.bestMove ?? p.uci;
  const row: ReviewTrainingRow = {
    game_id: gameId,
    fen: p.fenBefore,
    move_number: moveNumber,
    played_move: p.uci,
    correct_moves: [{ move: best, eval: p.evalBefore }],
    eval_before: p.evalBefore,
    eval_after: p.evalAfter,
    eval_swing: Math.max(0, Math.round(lost)),
    side_to_move: p.mover,
    phase: derivePhase(moveNumber, p.fenBefore),
    kind: 'tactic',
    solution_line: {
      pv: (p.pv?.length ? p.pv : [best]).slice(0, 10),
      playedPv: (p.replyPv ?? []).slice(0, 10),
      v: 1,
    },
    analysis_depth: depth,
  };
  if (lost < inaccuracyThresholdPercent) row.deepened_at = nowIso;
  return row;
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

/**
 * White's win% after each ply, for the eval graph (0 = Black winning, 100 =
 * White). A game that ends on the board ends the line at the top or bottom
 * (mate) or the middle (stalemate, a draw by rule), whatever the engine said.
 */
export function evalSeries(plies: readonly ReviewPly[]): number[] {
  return plies.map((p, i) => {
    const over = i === plies.length - 1 ? terminalState(p.fenAfter) : null;
    if (over === 'checkmate') return p.mover === 'white' ? 100 : 0;
    if (over) return 50;
    const afterForMover = 100 - winPercent(p.evalAfter);
    return p.mover === 'white' ? afterForMover : 100 - afterForMover;
  });
}

/**
 * An engine score (side to move) as White-relative text: "+0.8", "-2.3",
 * "#3", "#-2". The engine's "mate 0" (the side to move is mated) reads
 * `checkmate`, never "#0".
 */
export function formatEval(scoreCp: number, sideToMove: 'white' | 'black', checkmate = 'Checkmate'): string {
  const white = sideToMove === 'white' ? scoreCp : -scoreCp;
  if (Math.abs(white) >= 9000) {
    const mateIn = 10000 - Math.abs(white);
    if (mateIn === 0) return checkmate;
    return white > 0 ? `#${mateIn}` : `#-${mateIn}`;
  }
  const pawns = white / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export type TerminalState = 'checkmate' | 'stalemate' | 'draw';

/** How the game stands on the board: mate, stalemate, a draw by rule (no history, so never threefold), or null. */
export function terminalState(fen: string): TerminalState | null {
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return null;
  }
  if (c.isCheckmate()) return 'checkmate';
  if (c.isStalemate()) return 'stalemate';
  if (c.isDraw()) return 'draw';
  return null;
}

/** The review's eval-line label for a finished position. */
export const TERMINAL_LABEL: Record<TerminalState, string> = {
  checkmate: 'Checkmate',
  stalemate: 'Stalemate',
  draw: 'Draw',
};

/**
 * White's share of the review's eval bar (0–100): full for the side that
 * mated, half for a drawn position, else White's win% from the engine score
 * (side to move), or half while there's no score yet.
 */
export function evalBarWhite(fen: string, scoreCp: number | null): number {
  const sideToMove = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const over = terminalState(fen);
  if (over === 'checkmate') return sideToMove === 'white' ? 0 : 100;
  if (over) return 50;
  if (scoreCp == null) return 50;
  return sideToMove === 'white' ? winPercent(scoreCp) : 100 - winPercent(scoreCp);
}
