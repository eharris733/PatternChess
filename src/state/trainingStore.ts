import { create } from 'zustand';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import { Blunder, CorrectMove, isCorrectMove, SPACED_REPETITION_DAYS } from '../models/blunder';
import { applyDrillResult } from './drills/applyDrillResult';
import { track } from '../lib/analytics';
import { isAttackingMiss } from '../lib/showcase';
import { GameRecord } from '../models/gameRecord';
import { UserProfile } from '../models/userProfile';
import { supabaseService } from '../services/supabaseService';
import { getStockfish } from '../hooks/useStockfish';
import {
  classify,
  classifySwing,
  inaccuracyThresholdPercent,
  winPercent,
} from '../chess/winningChances';
import {
  BlunderContext,
  ContextFilter,
  computeBlunderContext,
} from '../chess/blunderContext';
import { CASTLING_NORMALIZE, isUciMove, moveToUci, parseUciMove, toKey } from '../chess/moveUtils';
import {
  buildLineMoves,
  buildRefutationPairs,
  type ReviewMove,
} from '../chess/refutationLines';
import { computeDrillLine } from '../chess/solutionLine';
import { answerFact, lineFromUci, refutationFact } from '../learn/describeRefutation';
import { answerText, refutationText } from '../lib/refutationText';
import type { MovePair } from '../components/MoveSequencePanel';
import { detectTimezone, localDate } from '../services/streakService';
import { recordStreakActivity } from '../services/streakUpdate';
import { queryClient } from '../lib/queryClient';
import { parseGame } from '../services/pgnParserService';
import { introLineTo, type IntroLine } from '../chess/openingLine';
import { currentT } from '../i18n/useT';
import { drillSide } from './drills/drillSide';

// Per-drill SR writes are fire-and-forget, but leaving a session (e.g. to change
// the theme) must not drop them or re-serve a stale "due" list on return. Track
// every in-flight write so we can flush before invalidating caches.
const pendingDrillWrites = new Set<Promise<unknown>>();
function trackDrillWrite(p: Promise<unknown>): void {
  pendingDrillWrites.add(p);
  void p.finally(() => pendingDrillWrites.delete(p));
}

// Await all pending drill writes, then drop the cached due-blunders list so the
// next training entry refetches true post-drill state instead of replaying
// just-solved puzzles. Fire-and-forget by callers; safe to run while unmounted.
async function flushDrillWritesAndRefreshDue(): Promise<void> {
  if (pendingDrillWrites.size > 0) {
    await Promise.allSettled([...pendingDrillWrites]);
  }
  queryClient.removeQueries({ queryKey: ['blunders', 'due'] });
  queryClient.removeQueries({ queryKey: ['blunders', 'forGames'] });
  // Practice ahead is a queue too: never restart it from the pre-session list.
  queryClient.removeQueries({ queryKey: ['blunders', 'upcoming'] });
  // Active queries refetch now; inactive ones (dashboard stats, vault) are
  // marked stale and refetch when next mounted, instead of all firing at once
  // the moment you leave training.
  void queryClient.invalidateQueries({ queryKey: ['blunders'] });
  // Session counts feed the daily plan and the /path total.
  void queryClient.invalidateQueries({ queryKey: ['training', 'drillsToday'] });
  void queryClient.invalidateQueries({ queryKey: ['training', 'totals'] });
}

/**
 * Wait for every in-flight drill/session write, then drop the cached queues —
 * for restarting a session in place ("Keep training"), where the next queue
 * must reflect the one just finished.
 */
export const flushTrainingWrites = flushDrillWritesAndRefreshDue;

/**
 * Run a training-screen write in the background (e.g. an endgame slip added to
 * the queue) so the next position never waits on it, while a restart's flush
 * still does. The promise must handle its own errors.
 */
export function trackTrainingWrite(p: Promise<unknown>): void {
  trackDrillWrite(p);
}

/**
 * Wait for every in-flight drill/session write, then refetch what the daily
 * plan and the free limits count (opening drills' `last_drilled_at`, today's
 * session rows), so a finished session's summary — and the next session's
 * caps — see the drills just played. Keeps the queues (unlike the flush above).
 */
export async function refreshPlanCounts(): Promise<void> {
  if (pendingDrillWrites.size > 0) {
    await Promise.allSettled([...pendingDrillWrites]);
  }
  await Promise.allSettled([
    queryClient.invalidateQueries({ queryKey: ['blunders', 'kind'] }),
    queryClient.invalidateQueries({ queryKey: ['blunders', 'dueCount'] }),
    queryClient.invalidateQueries({ queryKey: ['blunders', 'upcoming'] }),
    queryClient.invalidateQueries({ queryKey: ['training'] }),
  ]);
}

export type TrainingPhase =
  | 'loading'
  /** Opening drills: the game's opening plays out on the board before the prompt. */
  | 'introducing'
  | 'reviewing'
  | 'solving'
  | 'correct'
  | 'incorrect'
  /**
   * The answer after DRILL_TRIES misses on one position: the board shows the
   * missed position with the best move drawn, the panel the answer and Next.
   */
  | 'revealed'
  | 'complete'
  | 'empty';

/**
 * Misses on one position before its answer shows (2026-12-16 review round 2):
 * misses 1 and 2 slide back with nothing revealed, the third reveals it.
 */
export const DRILL_TRIES = 3;

export interface IncorrectFeedback {
  message: string;
  tone: 'danger' | 'warning' | 'info' | 'success';
  /** What the reply does to the move just played ("Black wins the queen."), when there is something plain to say. */
  why?: string | null;
}

/**
 * How an opening drill was solved — drives the "Book move" / "Good move"
 * verdict. `book` = a theory move strong players play; `best` = the engine's
 * top move (engine-sourced drills, past the book); `sound` = another
 * engine-approved move (within the 5% accept bar).
 */
export interface OpeningVerdict {
  kind: 'book' | 'best' | 'sound';
  uci: string;
  san: string;
  /** Position the move was played from (the drill FEN). */
  fen: string;
  /** Main theory move, when the user's move wasn't it. */
  theorySan: string | null;
}

export interface DeleteResult {
  ok: boolean;
  error?: string;
}

export interface SnoozeResult {
  ok: boolean;
  /** The position's new due date. */
  until?: Date;
  error?: string;
}

export interface StreakSnapshot {
  currentStreakDays: number;
  longestStreakDays: number;
  lastDrillLocalDate: string | null;
  timezone: string | null;
  streakFreezes: number;
}

export interface TrainingStateShape {
  phase: TrainingPhase;
  blunders: Blunder[];
  currentIndex: number;
  totalCorrect: number;
  totalAttempted: number;
  /**
   * First attempts that count toward the daily "Train N positions" goal —
   * every kind except openings, which have their own daily step. These are
   * what `training_sessions` persists; `total*` stay for the session summary.
   */
  goalCorrect: number;
  goalAttempted: number;
  /**
   * Free players' daily cap (feedback round 2): how many more goal positions
   * (first attempts, openings excluded) this session may hand out before the
   * day's plan is done. null = no cap (supporters). Set by TrainingRoute.
   */
  dailyCap: number | null;
  /** First-attempt positions solved today before this session started (see setDailyCap). */
  correctBefore: number;
  /**
   * Free players' opening-review cap: how many more opening drills (first
   * attempts) this session may hand out today. null = no cap (supporters).
   */
  openingsCap: number | null;
  /** The session ended because the daily cap was reached (not because the queue ran out). */
  cappedOut: boolean;
  /** Which daily limit ended it: positions if any skipped item was a goal position, else openings. */
  cappedKind: 'positions' | 'openings' | null;
  attemptedBlunderIds: Set<string>;
  /**
   * First-attempt result per position, in the order played (true = solved
   * first try). Drives the session segments and the summary (2026-12-16
   * review, item 3).
   */
  sessionLog: boolean[];
  /** The position behind each `sessionLog` entry. */
  sessionOrder: string[];
  /**
   * Missed positions solved cleanly since. A missed position comes back later
   * in the same session until it is in here (2026-12-20): a session ends with
   * everything solved.
   */
  fixedIds: Set<string>;
  /** Positions this session moved up a mastery box, and those that reached mastered. */
  boxesUp: number;
  newlyMastered: number;
  /** Misses on the position on the board (a miss slides back; after DRILL_TRIES the answer shows). */
  missStreak: number;
  fen: string;
  orientation: 'white' | 'black';
  movableFor: 'white' | 'black' | 'both' | null;
  lastMove: [string, string] | null;
  shapes: DrawShape[];
  blunderSan: string;
  refutationMoves: ReviewMove[];
  refutationPairs: MovePair[];
  activeRefutationIndex: number | null;
  /** Engine refutation of the wrong move the user just played (incorrect phase). */
  playedRefutationMoves: ReviewMove[];
  playedRefutationPairs: MovePair[];
  activePlayedRefutationIndex: number | null;
  /**
   * The stored solution from the position the user missed: best move first,
   * then the rest of the drill line. Computed on every miss, shown only in
   * the `revealed` phase (never before the third miss).
   */
  solutionMoves: ReviewMove[];
  solutionPairs: MovePair[];
  /** What the answer wins ("It wins the queen."), shown with it once revealed. */
  answerWhy: string | null;
  /** -1 = the missed position with the best-move arrow; null = not on the board. */
  activeSolutionIndex: number | null;
  postCorrectMoves: ReviewMove[];
  postCorrectPairs: MovePair[];
  activePostCorrectIndex: number | null;
  postCorrectStartsWithWhite: boolean;
  incorrectFeedback: IncorrectFeedback | null;
  /**
   * Live engine swing (raw before/after scoreCp, same convention as
   * blunder.evalBefore/evalAfter) for the move the user just played this
   * attempt — distinct from the blunder's stored swing, which is for the
   * *original* game blunder. Null until an incorrect/nudge attempt computes
   * one; cleared on every fresh solving attempt.
   */
  /** Swing of the move the user just played (SAN for the label); null = show the game's move. */
  livePlayedEval: { before: number; after: number; san?: string } | null;
  /**
   * When true, the incorrect-phase action requeues the position later in the
   * session; when false (a "good but not best" nudge) it retries in place.
   */
  incorrectRequeue: boolean;
  /**
   * Whether the attempt that produced the current `incorrect` phase was the
   * drill's first attempt this session — false means a repeat wrong try,
   * which is what gates the refutation-autoplay behavior in the route.
   */
  lastAttemptWasFirst: boolean;
  evaluating: boolean;
  game: GameRecord | null;
  currentContext: BlunderContext | null;
  contextFilter: ContextFilter | null;
  showWhatYouPlayed: boolean;
  hintLevel: 0 | 1 | 2;
  sessionId: string | null;
  streakSnapshot: StreakSnapshot | null;
  streakApplied: boolean;
  /**
   * UI flag: show the "Try again / You missed this last time" banner + suppress
   * the literal "Try again" SR pill label. Active only at the *initial presentation*
   * of a previously-failed position within a drill session — cleared as soon as
   * the user makes any move (correct, incorrect, or "good but not best").
   * Decoupled from `blunder.lastDrillFailed`, which persists across sessions.
   */
  pendingTryAgain: boolean;
  /** Blunders the user has made at least one move on this session — used to gate `pendingTryAgain` across retries. */
  interactedBlunderIds: Set<string>;
  playedMovesFromBlunder: string[];
  /**
   * The current drill's solution sequence (see computeDrillLine): even indices
   * are the user's moves, odd indices auto-played opponent replies. A single
   * entry (or the legacy no-line fallback) makes the drill single-move.
   */
  drillPlies: string[];
  /** Index into drillPlies of the user ply being solved (0, 2, 4 …). */
  drillPly: number;
  userMovesRequired: number;
  /** Transient mid-sequence feedback ("Correct — keep going") shown while solving. */
  stepFeedback: string | null;
  /**
   * Monotonic token guarding the delayed opponent auto-reply: bumped on every
   * load/reset so a pending setTimeout from a stale drill can never mutate the
   * board of the one that replaced it.
   */
  sequenceToken: number;
  /**
   * Profile preference (mirrored in by TrainingRoute): show the review step
   * (played move + refutation) before solving. When false — the default — new
   * and retry positions go straight to solving, and the review content is
   * revealed only after the attempt via ensureBlunderRefutation().
   */
  revealBeforeSolve: boolean;
  /**
   * User-facing message set when a background persistence write (session
   * progress, correct-move record) fails. Null when everything has saved.
   * Surfaced as a dismissible banner in TrainingRoute so a failed write is no
   * longer silent. Cleared on `reset` and via `clearPersistError`.
   */
  persistError: string | null;
  /** Opening drills: the opening as played in the user's game, stepped by the route. */
  openingIntro: IntroLine | null;
  /** Opening drills: set on a correct answer, and on the revealed answer. */
  openingVerdict: OpeningVerdict | null;
  /**
   * Set on a first attempt (solve or miss) at a position that wasn't due yet:
   * mastery stayed put and the position is next due at this date
   * (applyDrillResult's `practice`).
   */
  practiceDueAt: Date | null;

  clearPersistError: () => void;
  /** Put intro position `i` on the board (phase 'introducing'). */
  setIntroIndex: (i: number) => void;
  /** End the intro (or skip it) and prompt for the move. */
  finishIntro: () => void;
  setRevealBeforeSolve: (value: boolean) => void;
  /**
   * Free players' remaining goal positions and opening reviews for today
   * (null = no cap). Call before setBlunders.
   */
  /**
   * `correctBefore`: positions solved today before this session (server
   * count), so a guest's "You solved N of 5" spans reloads.
   */
  setDailyCap: (cap: number | null, openingsCap?: number | null, correctBefore?: number) => void;
  ensureBlunderRefutation: () => Promise<void>;
  setBlunders: (blunders: Blunder[]) => void;
  /**
   * Positions that appeared mid-session (a first import still analyzing,
   * 2026-12-03): rows not in the session join the part not played yet, which
   * `rank` re-orders together with the untried rows already there (retries of
   * missed positions keep their places). A session that ran out (`complete`,
   * not capped) picks up the first new row at once. No-op before the session
   * starts — setBlunders handles that.
   */
  mergeQueue: (rows: Blunder[], rank?: (untried: Blunder[]) => Blunder[]) => void;
  setContextFilter: (filter: ContextFilter | null) => void;
  beginSession: (profile: UserProfile) => Promise<void>;
  loadCurrentBlunder: () => Promise<void>;
  proceedFromReview: () => void;
  processMove: (move: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }) => Promise<void>;
  /**
   * Record the outcome of a drill whose board interaction ran OUTSIDE this
   * store (e.g. the endgame play-out panel). Applies the same SR advancement,
   * session totals, and streak handling as processMove, then enters the
   * correct/incorrect phase so the standard Next/Continue flow applies.
   */
  completeExternalDrill: (opts: { success: boolean; feedback?: IncorrectFeedback | null }) => void;
  /**
   * Forfeit the clean first attempt on the current item from an external drill
   * (e.g. taking a hint in the endgame play-out) — mirrors showHint's counting.
   */
  markExternalAttempt: () => void;
  /** The revealed answer has been played on the board (Next waits for it). */
  answerPlayed: boolean;
  /** Plays the revealed answer (only that move is accepted). */
  playRevealedAnswer: (move: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }) => void;
  /** Next position: after a solve (`correct`) or a revealed answer (`revealed`). */
  advance: () => void;
  /**
   * Move past the current item without an attempt or an SR write — for an
   * external drill whose position can't be played (endgame play-out start
   * with no move for the user).
   */
  skipCurrent: () => void;
  /**
   * After a miss: back to the position to try again, or, once the position
   * has DRILL_TRIES misses, the `revealed` answer. SR is untouched (only the
   * first attempt counted).
   */
  retry: () => void;
  requeueAndAdvance: () => void;
  deleteCurrent: () => Promise<DeleteResult>;
  /**
   * Park the current position for a week or a month: it leaves this session
   * and the due queue, and its mastery stays where it is.
   */
  snoozeCurrent: (days: 7 | 30) => Promise<SnoozeResult>;
  toggleShowWhatYouPlayed: () => void;
  showHint: () => void;
  selectRefutationIndex: (idx: number) => void;
  selectPlayedRefutationIndex: (idx: number) => void;
  selectSolutionIndex: (idx: number) => void;
  selectPostCorrectIndex: (idx: number) => void;
  reset: () => void;
}

type InitialShape = Omit<TrainingStateShape,
  | 'setRevealBeforeSolve'
  | 'ensureBlunderRefutation'
  | 'setBlunders'
  | 'mergeQueue'
  | 'setContextFilter'
  | 'beginSession'
  | 'loadCurrentBlunder'
  | 'proceedFromReview'
  | 'processMove'
  | 'completeExternalDrill'
  | 'markExternalAttempt'
  | 'advance'
  | 'skipCurrent'
  | 'retry'
  | 'requeueAndAdvance'
  | 'deleteCurrent'
  | 'snoozeCurrent'
  | 'toggleShowWhatYouPlayed'
  | 'showHint'
  | 'selectRefutationIndex'
  | 'selectPlayedRefutationIndex'
  | 'selectSolutionIndex'
  | 'playRevealedAnswer'
  | 'selectPostCorrectIndex'
  | 'clearPersistError'
  | 'setDailyCap'
  | 'setIntroIndex'
  | 'finishIntro'
  | 'reset'>;

function makeInitial(): InitialShape {
  return {
    phase: 'loading',
    blunders: [],
    currentIndex: 0,
    totalCorrect: 0,
    totalAttempted: 0,
    goalCorrect: 0,
    goalAttempted: 0,
    dailyCap: null,
    correctBefore: 0,
    openingsCap: null,
    cappedOut: false,
    cappedKind: null,
    attemptedBlunderIds: new Set<string>(),
    sessionLog: [],
    sessionOrder: [],
    fixedIds: new Set<string>(),
    boxesUp: 0,
    newlyMastered: 0,
    missStreak: 0,
    fen: new Chess().fen(),
    orientation: 'white',
    movableFor: null,
    lastMove: null,
    shapes: [],
    blunderSan: '',
    refutationMoves: [],
    refutationPairs: [],
    activeRefutationIndex: null,
    playedRefutationMoves: [],
    playedRefutationPairs: [],
    activePlayedRefutationIndex: null,
    solutionMoves: [],
    solutionPairs: [],
    answerWhy: null,
    activeSolutionIndex: null,
    postCorrectMoves: [],
    postCorrectPairs: [],
    activePostCorrectIndex: null,
    postCorrectStartsWithWhite: true,
    incorrectFeedback: null,
    livePlayedEval: null,
    evaluating: false,
    game: null,
    currentContext: null,
    contextFilter: null,
    showWhatYouPlayed: false,
    hintLevel: 0,
    sessionId: null,
    streakSnapshot: null,
    streakApplied: false,
    pendingTryAgain: false,
    interactedBlunderIds: new Set<string>(),
    playedMovesFromBlunder: [],
    drillPlies: [],
    drillPly: 0,
    userMovesRequired: 1,
    stepFeedback: null,
    sequenceToken: 0,
    incorrectRequeue: false,
    lastAttemptWasFirst: true,
    revealBeforeSolve: false,
    persistError: null,
    openingIntro: null,
    openingVerdict: null,
    answerPlayed: false,
    practiceDueAt: null,
  };
}

function sameUci(a: string, b: string): boolean {
  return (CASTLING_NORMALIZE[a] ?? a) === (CASTLING_NORMALIZE[b] ?? b);
}

/** Classify a correct opening answer (see OpeningVerdict). */
function openingVerdictFor(blunder: Blunder, uci: string, san: string): OpeningVerdict {
  const data = blunder.drillData && 'theoryMoves' in blunder.drillData ? blunder.drillData : null;
  const theory = data?.theoryMoves ?? [];
  const hit = theory.find((t) => sameUci(t.uci, uci));
  // Engine-sourced drills list engine candidates too; only moves strong
  // players actually chose count as book.
  const isBook = !!hit && (data?.source === 'book' || hit.games > 0);
  const engineTop = theory.find((t) => t.engineBest)?.uci ?? blunder.correctMoves[0]?.move;
  const isBest = !!hit?.engineBest || (!!engineTop && sameUci(engineTop, uci));
  const main = theory[0] ?? null;
  return {
    kind: isBook ? 'book' : isBest ? 'best' : 'sound',
    uci,
    san,
    fen: blunder.fen,
    theorySan: main && !sameUci(main.uci, uci) ? main.san : null,
  };
}

// Monotonic source for sequenceToken — module-level so a reset (which zeroes
// the state token) can never recycle a value a pending timeout still holds.
let nextSequenceToken = 0;

// Bumped by every loadCurrentBlunder call and by anything that replaces the
// queue or resets the store. A load that waited (the game fetch for an opening
// drill's intro) must not paint its position over a newer load: the board and
// the side-to-move prompt would then come from two different positions.
let loadGeneration = 0;

// When the current drill was put on the board. A "Next" press that lands on
// the new drill (a double click on Continue) must not skip it too.
let drillShownAt = 0;
const DOUBLE_PRESS_GUARD_MS = 600;

/** Replay a UCI prefix from a base FEN; null if any ply fails to apply. */
function replayFen(baseFen: string, plies: string[]): string | null {
  let chess: Chess;
  try {
    chess = new Chess(baseFen);
  } catch {
    return null;
  }
  for (const uci of plies) {
    const std = CASTLING_NORMALIZE[uci] ?? uci;
    const m = parseUciMove(std);
    try {
      if (!chess.move({ from: m.from, to: m.to, promotion: m.promotion })) return null;
    } catch {
      return null;
    }
  }
  return chess.fen();
}

/**
 * The answer to the position the user just missed: the remaining drill plies
 * from the step position (best move first), as a green-taggable line. Falls
 * back to the stored best move for legacy rows with no drill line.
 */
function buildSolutionLine(opts: {
  stepFen: string;
  plies: string[];
  moveNumber: number;
  sideToMove: string;
}): { pairs: MovePair[]; movesPlusFirst: ReviewMove[] } | null {
  const moves = buildLineMoves(
    opts.stepFen,
    opts.plies.map((p) => CASTLING_NORMALIZE[p] ?? p),
  );
  const first = moves[0];
  if (!first) return null;
  return buildRefutationPairs({
    fen: opts.stepFen,
    moveNumber: opts.moveNumber,
    sideToMove: opts.sideToMove,
    firstSan: first.san,
    firstUci: first.uci,
    tag: 'BEST',
    pvMoves: moves.slice(1),
  });
}


/**
 * Report a failed background persistence write: log it and surface a
 * dismissible banner via the store, instead of swallowing it silently. Safe to
 * call from module-level helpers — `useTrainingStore` is resolved at call time,
 * by which point the store exists.
 */
function notePersistFailure(label: string, err: unknown): void {
  console.warn(`[training] ${label} failed`, err);
  useTrainingStore.setState({ persistError: currentT()('train.store.persistError') });
}

/** Opening drills have their own daily step; they never fill "Train N positions". */
/** Analytics props for a drill (src/lib/analytics.ts): what kind of position it is, never the position. */
function drillProps(b: Blunder): Record<string, unknown> {
  return {
    kind: b.kind,
    phase: b.phase,
    swing: b.evalSwing,
    attacking: isAttackingMiss(b),
    defensive: b.motifs.includes('defensiveMistake'),
    is_new: b.timesAttempted === 0,
  };
}

function countsTowardGoal(blunder: Blunder): boolean {
  return blunder.kind !== 'opening';
}

/** Whether a free player's daily cap is used up for this session. */
/** The position `missStreak` counts misses on (a retry reloads the same one). */
let missStreakFor: string | null = null;

/**
 * Positions this session will hand out, fixed when it starts (2026-12-16
 * review, item 3: the old denominator grew from 1/2 to 1/130 mid-session):
 * every position tried so far plus the untried ones the daily limits still
 * let through.
 */
export function sessionTotalOf(
  s: Pick<TrainingStateShape, 'blunders' | 'attemptedBlunderIds' | 'dailyCap' | 'openingsCap' | 'goalAttempted'>,
): number {
  let goal = s.goalAttempted;
  let openings = openingsAttempted(s);
  let total = s.attemptedBlunderIds.size;
  const seen = new Set<string>();
  for (const b of s.blunders) {
    if (s.attemptedBlunderIds.has(b.id) || seen.has(b.id)) continue;
    seen.add(b.id);
    if (countsTowardGoal(b)) {
      if (s.dailyCap != null && goal >= s.dailyCap) continue;
      goal++;
    } else {
      if (s.openingsCap != null && openings >= s.openingsCap) continue;
      openings++;
    }
    total++;
  }
  return total;
}

function capReached(s: Pick<TrainingStateShape, 'dailyCap' | 'goalAttempted'>): boolean {
  return s.dailyCap != null && s.goalAttempted >= s.dailyCap;
}

/** Opening drills first-attempted this session. */
function openingsAttempted(s: Pick<TrainingStateShape, 'blunders' | 'attemptedBlunderIds'>): number {
  let n = 0;
  for (const b of s.blunders) if (b.kind === 'opening' && s.attemptedBlunderIds.has(b.id)) n++;
  return n;
}

/**
 * Whether a free player's daily limit keeps `blunder` from being handed out:
 * a new goal position past the positions cap, or a new opening drill past the
 * openings cap. Positions already tried this session (requeued misses) still play.
 */
function blockedByCap(
  s: Pick<TrainingStateShape, 'dailyCap' | 'openingsCap' | 'goalAttempted' | 'blunders' | 'attemptedBlunderIds'>,
  blunder: Blunder,
): boolean {
  if (s.attemptedBlunderIds.has(blunder.id)) return false;
  if (countsTowardGoal(blunder)) return capReached(s);
  return s.openingsCap != null && openingsAttempted(s) >= s.openingsCap;
}

/** The session's first-try record after a position's first attempt. */
function logFirst(
  s: Pick<TrainingStateShape, 'sessionLog' | 'sessionOrder'>,
  blunder: Blunder,
  isFirstAttempt: boolean,
  ok: boolean,
): Pick<TrainingStateShape, 'sessionLog' | 'sessionOrder'> {
  if (!isFirstAttempt) return { sessionLog: s.sessionLog, sessionOrder: s.sessionOrder };
  return { sessionLog: [...s.sessionLog, ok], sessionOrder: [...s.sessionOrder, blunder.id] };
}

/** Missed on the first try and not solved cleanly since. */
export function stillMissed(
  s: Pick<TrainingStateShape, 'sessionLog' | 'sessionOrder' | 'fixedIds'>,
  id: string,
): boolean {
  const i = s.sessionOrder.indexOf(id);
  return i >= 0 && !s.sessionLog[i] && !s.fixedIds.has(id);
}

/** How many missed positions still have to be solved before the session ends. */
export function missesLeft(s: Pick<TrainingStateShape, 'sessionLog' | 'sessionOrder' | 'fixedIds'>): number {
  return s.sessionOrder.filter((id) => stillMissed(s, id)).length;
}

/** In a long session (no fixed size) a miss returns after this many others, not at the very end. */
const RETURN_AFTER = 10;

/** The queue with the position on the board added again when it's still missed. */
function withReturn(s: TrainingStateShape): Blunder[] {
  const b = s.blunders[s.currentIndex];
  if (!b || !stillMissed(s, b.id)) return s.blunders;
  const newLeft = sessionTotalOf(s) - s.attemptedBlunderIds.size;
  const at = newLeft > RETURN_AFTER * 2 ? s.currentIndex + 1 + RETURN_AFTER : s.blunders.length;
  return [...s.blunders.slice(0, at), b, ...s.blunders.slice(at)];
}

/** The session is over: because a limit kept new positions back, or because nothing is left. */
function finished(
  s: TrainingStateShape,
): Pick<TrainingStateShape, 'phase'> & Partial<Pick<TrainingStateShape, 'cappedOut' | 'cappedKind'>> {
  const held = s.blunders.filter((b) => blockedByCap(s, b));
  if (held.length === 0) return { phase: 'complete' };
  return { phase: 'complete', cappedOut: true, cappedKind: held.some(countsTowardGoal) ? 'positions' : 'openings' };
}

function goalCounts(
  s: Pick<TrainingStateShape, 'goalAttempted' | 'goalCorrect'>,
  blunder: Blunder,
  isFirstAttempt: boolean,
  credited: boolean,
): Pick<TrainingStateShape, 'goalAttempted' | 'goalCorrect'> {
  if (!isFirstAttempt || !countsTowardGoal(blunder)) return { goalAttempted: s.goalAttempted, goalCorrect: s.goalCorrect };
  return { goalAttempted: s.goalAttempted + 1, goalCorrect: s.goalCorrect + (credited ? 1 : 0) };
}

/** The session's mastery boxes after a drill that started at `cycleBefore`. */
function boxCounts(
  s: Pick<TrainingStateShape, 'boxesUp' | 'newlyMastered'>,
  blunder: Blunder,
  cycleBefore: number,
): Pick<TrainingStateShape, 'boxesUp' | 'newlyMastered'> {
  const up = blunder.cycleNumber > cycleBefore;
  return {
    boxesUp: s.boxesUp + (up ? 1 : 0),
    newlyMastered: s.newlyMastered + (up && blunder.cycleNumber >= SPACED_REPETITION_DAYS.length ? 1 : 0),
  };
}

function endActiveSession(state: TrainingStateShape): void {
  if (!state.sessionId) return;
  if (state.goalAttempted === 0) return;
  trackDrillWrite(
    supabaseService.updateTrainingSession(state.sessionId, {
      blundersAttempted: state.goalAttempted,
      blundersCorrect: state.goalCorrect,
      endedAt: new Date(),
    })
      .catch((err) => notePersistFailure('endActiveSession', err)),
  );
}

async function applyStreakUpdate(snapshot: StreakSnapshot): Promise<void> {
  await recordStreakActivity(snapshot);
}

const gameCache = new Map<string, GameRecord>();
// In-flight `getGame` reads, so the prefetch and the load share one request.
const gameFetches = new Map<string, Promise<GameRecord | null>>();

/** The game behind a drill: cached, in flight, or fetched now. Never throws. */
function fetchGame(gameId: string): Promise<GameRecord | null> {
  const hit = gameCache.get(gameId);
  if (hit) return Promise.resolve(hit);
  let pending = gameFetches.get(gameId);
  if (!pending) {
    pending = supabaseService
      .getGame(gameId)
      .then((g) => {
        gameCache.set(gameId, g);
        return g;
      })
      .catch(() => null)
      .finally(() => gameFetches.delete(gameId));
    gameFetches.set(gameId, pending);
  }
  return pending;
}

/**
 * How long a first-showing opening drill waits for its game (the intro replays
 * it) before it starts without the intro. Every other drill never waits on the
 * network: the board appears at once and the game's details fill in after.
 */
const OPENING_INTRO_GAME_WAIT_MS = 1500;

/**
 * Fill in the game (player names, clocks, share labels) once it arrives, if
 * the same showing of the same drill is still on the board.
 */
async function patchGameWhenLoaded(
  gamePromise: Promise<GameRecord | null>,
  blunder: Blunder,
  sequenceToken: number,
): Promise<void> {
  const game = await gamePromise;
  if (!game) return;
  const cur = useTrainingStore.getState();
  if (cur.sequenceToken !== sequenceToken || cur.blunders[cur.currentIndex]?.id !== blunder.id) return;
  useTrainingStore.setState({ game, currentContext: computeBlunderContext(blunder, game) });
}

function waitAtMost<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void p.then((v) => {
      clearTimeout(timer);
      resolve(v);
    });
  });
}

function tryMoveSan(fen: string, uci: string): string | null {
  try {
    const chess = new Chess(fen);
    const m = parseUciMove(uci);
    const result = chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    return result?.san ?? null;
  } catch {
    return null;
  }
}

function sanFromUci(fen: string, uci: string): string {
  const direct = tryMoveSan(fen, uci);
  if (direct) return direct;
  const normalized = CASTLING_NORMALIZE[uci];
  if (normalized) {
    const san = tryMoveSan(fen, normalized);
    if (san) return san;
  }
  return uci;
}

function classifyShortLabel(b: Blunder): 'Blunder' | 'Mistake' | 'Inaccuracy' {
  const { classification } = classifySwing(b.evalBefore, b.evalAfter);
  if (classification === 'blunder') return 'Blunder';
  if (classification === 'inaccuracy') return 'Inaccuracy';
  return 'Mistake';
}

/**
 * Replay the original blunder and ask the engine why it fails. Shared by the
 * pre-solve review step and the post-attempt reveal (hidden mode). Returns
 * null when the stored move can't be replayed or the engine is unavailable.
 */
async function computeOriginalRefutation(
  blunder: Blunder,
  blunderSan: string,
  currentContext: BlunderContext | null,
): Promise<{ pairs: MovePair[]; movesPlusFirst: ReviewMove[] } | null> {
  let afterFen: string;
  try {
    const chess = new Chess(blunder.fen);
    const stdUci = CASTLING_NORMALIZE[blunder.playedMove] ?? blunder.playedMove;
    const stdM = parseUciMove(stdUci);
    const result = chess.move({ from: stdM.from, to: stdM.to, promotion: stdM.promotion });
    if (!result) return null;
    afterFen = chess.fen();
  } catch {
    return null;
  }

  try {
    const sf = await getStockfish();
    const ev = await sf.evaluatePositionFull(afterFen, 18);
    const pvMoves = buildLineMoves(afterFen, ev.principalVariation);
    // The move row carries a single tag notating the move. Prefer the
    // game-state context (it's the more specific signal); for a roughly
    // equal position fall back to the blunder classification so the row is
    // never left untagged.
    const moveTag =
      currentContext?.gameState === 'missedWin'
        ? 'Missed win'
        : currentContext?.gameState === 'alreadyLosing'
          ? 'Already losing'
          : classifyShortLabel(blunder).toUpperCase();
    return buildRefutationPairs({
      fen: blunder.fen,
      moveNumber: blunder.moveNumber,
      sideToMove: blunder.sideToMove,
      firstSan: blunderSan,
      firstUci: blunder.playedMove,
      contextTags: [moveTag],
      pvMoves,
    });
  } catch {
    return null;
  }
}

function buildPostCorrectPairs(
  preCorrectFen: string,
  correctSan: string,
  correctUci: string,
  pvMoves: ReviewMove[],
): { pairs: MovePair[]; movesPlusCorrect: ReviewMove[]; startsWithWhite: boolean; startMoveNum: number } {
  const startsWithWhite = preCorrectFen.split(' ')[1] === 'w';
  const fullmoves = Number.parseInt(preCorrectFen.split(' ')[5] ?? '1', 10);
  const moves: ReviewMove[] = [
    { fenBefore: preCorrectFen, san: correctSan, uci: correctUci },
    ...pvMoves,
  ];

  const pairs: MovePair[] = [];
  if (startsWithWhite) {
    pairs.push({
      moveNumber: fullmoves,
      white: { san: correctSan, key: 'p0', tag: 'CORRECT' },
      black: moves[1] ? { san: moves[1].san, key: 'p1' } : undefined,
    });
    for (let i = 2; i < moves.length; i += 2) {
      pairs.push({
        moveNumber: fullmoves + Math.floor(i / 2),
        white: { san: moves[i].san, key: `p${i}` },
        black: moves[i + 1] ? { san: moves[i + 1].san, key: `p${i + 1}` } : undefined,
      });
    }
  } else {
    pairs.push({
      moveNumber: fullmoves,
      white: undefined,
      black: { san: correctSan, key: 'p0', tag: 'CORRECT' },
    });
    for (let i = 1; i < moves.length; i += 2) {
      pairs.push({
        moveNumber: fullmoves + Math.floor((i + 1) / 2),
        white: { san: moves[i].san, key: `p${i}` },
        black: moves[i + 1] ? { san: moves[i + 1].san, key: `p${i + 1}` } : undefined,
      });
    }
  }
  return { pairs, movesPlusCorrect: moves, startsWithWhite, startMoveNum: fullmoves };
}

export const useTrainingStore = create<TrainingStateShape>((set, get) => ({
  ...makeInitial(),

  reset: () => {
    loadGeneration++;
    endActiveSession(get());
    void flushDrillWritesAndRefreshDue();
    // revealBeforeSolve is user data, not session state — it survives resets.
    set({ ...makeInitial(), revealBeforeSolve: get().revealBeforeSolve });
  },


  setIntroIndex: (i) => {
    const { phase, openingIntro } = get();
    if (phase !== 'introducing' || !openingIntro) return;
    const idx = Math.max(0, Math.min(i, openingIntro.fens.length - 1));
    set({ fen: openingIntro.fens[idx], lastMove: openingIntro.lastMoves[idx] });
  },

  finishIntro: () => {
    const { phase, openingIntro, blunders, currentIndex } = get();
    if (phase !== 'introducing') return;
    const blunder = blunders[currentIndex];
    if (!blunder) return;
    const playerSide = drillSide(blunder);
    set({
      phase: 'solving',
      fen: blunder.fen,
      movableFor: playerSide,
      lastMove: openingIntro ? openingIntro.lastMoves[openingIntro.lastMoves.length - 1] : null,
    });
  },

  beginSession: async (profile) => {
    const tz = profile.timezone ?? detectTimezone();
    const snapshot: StreakSnapshot = {
      currentStreakDays: profile.currentStreakDays,
      longestStreakDays: profile.longestStreakDays,
      lastDrillLocalDate: profile.lastDrillLocalDate,
      timezone: profile.timezone,
      streakFreezes: profile.streakFreezes,
    };
    set({ streakSnapshot: snapshot, streakApplied: false });
    try {
      const session = await supabaseService.createTrainingSession({
        localDate: localDate(tz),
      });
      if (session) set({ sessionId: session.id });
    } catch {
      /* session persistence is best-effort */
    }
  },

  setBlunders: (blunders) => {
    loadGeneration++;
    if (blunders.length === 0) {
      set({
        ...makeInitial(),
        phase: 'empty',
        contextFilter: get().contextFilter,
        revealBeforeSolve: get().revealBeforeSolve,
      });
      return;
    }
    set({
      blunders,
      currentIndex: 0,
      totalCorrect: 0,
      totalAttempted: 0,
      goalCorrect: 0,
      goalAttempted: 0,
      attemptedBlunderIds: new Set<string>(),
      sessionLog: [],
      sessionOrder: [],
      fixedIds: new Set<string>(),
      boxesUp: 0,
      newlyMastered: 0,
      missStreak: 0,
      phase: 'loading',
    });
    void get().loadCurrentBlunder();
  },

  mergeQueue: (rows, rank = (untried) => untried) => {
    const s = get();
    if (s.phase === 'loading' || s.phase === 'empty' || s.cappedOut) return;
    const known = new Set(s.blunders.map((b) => b.id));
    const fresh = rows.filter((b) => !known.has(b.id));
    if (fresh.length === 0) return;
    // Everything up to and including the position on the board stays put.
    const ranOut = s.phase === 'complete';
    const headLength = ranOut ? s.blunders.length : s.currentIndex + 1;
    const head = s.blunders.slice(0, headLength);
    const tail = s.blunders.slice(headLength);
    const ranked = rank([...tail.filter((b) => !s.attemptedBlunderIds.has(b.id)), ...fresh]);
    const nextTail: Blunder[] = [...ranked];
    tail.forEach((b, i) => {
      if (s.attemptedBlunderIds.has(b.id)) nextTail.splice(Math.min(i, nextTail.length), 0, b);
    });
    set({ blunders: [...head, ...nextTail] });
    if (ranOut) {
      set({ currentIndex: headLength, phase: 'loading' });
      void get().loadCurrentBlunder();
    }
  },

  setContextFilter: (filter) => {
    set({ contextFilter: filter });
  },

  setDailyCap: (cap, openingsCap = null, correctBefore = 0) => {
    set({ dailyCap: cap, openingsCap, correctBefore, cappedOut: false, cappedKind: null });
  },

  setRevealBeforeSolve: (value) => {
    set({ revealBeforeSolve: value });
  },

  clearPersistError: () => {
    set({ persistError: null });
  },

  /**
   * Lazily fetch the original-blunder refutation for the post-attempt reveal.
   * No-op when it's already loaded (e.g. the review step ran). Leaves the
   * board (fen/shapes) and activeRefutationIndex untouched so the user stays
   * on the post-attempt position until they click into the line.
   */
  ensureBlunderRefutation: async () => {
    const state = get();
    if (state.refutationPairs.length > 0) return;
    const blunder = state.blunders[state.currentIndex];
    if (!blunder) return;
    const blunderId = blunder.id;

    const refutation = await computeOriginalRefutation(
      blunder,
      state.blunderSan,
      state.currentContext,
    );
    if (!refutation) return;

    // The user may have advanced or retried while the engine was thinking.
    const cur = get();
    const curBlunder = cur.blunders[cur.currentIndex];
    if (!curBlunder || curBlunder.id !== blunderId) return;
    if (cur.phase !== 'correct' && cur.phase !== 'incorrect') return;
    set({
      refutationMoves: refutation.movesPlusFirst,
      refutationPairs: refutation.pairs,
    });
  },

  loadCurrentBlunder: async () => {
    const generation = ++loadGeneration;
    drillShownAt = Date.now();
    // Daily limits (free players): skip new positions of a kind whose limit
    // is used up (already-tried retries still play), and end the session once
    // only those are left.
    {
      const s = get();
      let i = s.currentIndex;
      while (i < s.blunders.length && blockedByCap(s, s.blunders[i])) i++;
      if (i > s.currentIndex && i >= s.blunders.length) {
        set({ currentIndex: i, ...finished(s) });
        return;
      }
      if (i !== s.currentIndex) set({ currentIndex: i });
    }
    const { blunders, currentIndex } = get();
    const blunder = blunders[currentIndex];
    if (!blunder) {
      set(finished(get()));
      return;
    }
    track('drill_started', { ...drillProps(blunder), index: currentIndex, retry: get().attemptedBlunderIds.has(blunder.id) });
    if (blunder.id !== missStreakFor) {
      missStreakFor = blunder.id;
      set({ missStreak: 0 });
    }

    // Prefetch the next blunder's game so advancing to it is instant.
    const upcomingGameId = blunders[currentIndex + 1]?.gameId ?? null;
    if (upcomingGameId) void fetchGame(upcomingGameId);

    // Never hold the board on the game read: the position comes from the
    // blunder row. A slow D1 (e.g. while sync analysis writes blunders) used
    // to leave "Continue" on a loading board for seconds. The game only adds
    // names, clocks and the opening intro, patched in when it lands.
    const gameId = blunder.gameId;
    const wantsOpeningIntro =
      blunder.kind === 'opening' && gameId != null && !get().interactedBlunderIds.has(blunder.id);
    let game: GameRecord | null = gameId ? (gameCache.get(gameId) ?? null) : null;
    const gamePromise: Promise<GameRecord | null> | null = gameId && !game ? fetchGame(gameId) : null;
    if (gamePromise && wantsOpeningIntro) {
      game = await waitAtMost(gamePromise, OPENING_INTRO_GAME_WAIT_MS);
      // Superseded while waiting (skip, delete, unmount): leave it to the newer load.
      if (generation !== loadGeneration || get().phase !== 'loading') return;
    }
    // A newer load (or a queue change / reset) started while the game was
    // fetching: this position is no longer the current one.
    if (generation !== loadGeneration) return;
    const cur = get();
    if (cur.blunders[cur.currentIndex]?.id !== blunder.id) return;

    const blunderSan = sanFromUci(blunder.fen, blunder.playedMove);
    const playerSide = drillSide(blunder);
    const currentContext = computeBlunderContext(blunder, game);

    // Multi-move sequence from the stored solution line; legacy rows (no line)
    // fall back to the single stored best move — exactly the one-move drill.
    const drill = computeDrillLine(blunder.fen, blunder.solutionLine, blunder.evalBefore);
    const drillPlies =
      drill.plies.length > 0
        ? drill.plies
        : blunder.correctMoves[0]
          ? [blunder.correctMoves[0].move]
          : [];
    const userMovesRequired = drill.plies.length > 0 ? drill.userMoveCount : 1;
    const sequenceToken = ++nextSequenceToken;
    const isNewBlunder = blunder.cycleNumber === 0 && blunder.timesAttempted === 0;
    const isRetry = blunder.lastDrillFailed;
    const pendingTryAgain = isRetry && !get().interactedBlunderIds.has(blunder.id);

    // Try to pre-play the blunder so we can show the position after the bad move.
    // If the FEN or move can't be parsed (corrupt data, exotic encoding), skip the
    // reviewing step entirely and fall through to solving — never leave phase='loading'.
    // The review step is opt-in (revealBeforeSolve); by default every position is
    // a blind test and the review content is revealed after the attempt.
    let preplay: { afterFen: string; lastMove: [string, string]; from: string; to: string } | null = null;
    // A slide-back after a miss (same blunder) never shows the review step again.
    const slideBack = missStreakFor === blunder.id && get().missStreak > 0;
    if ((isNewBlunder || isRetry) && get().revealBeforeSolve && !slideBack) {
      try {
        const chess = new Chess(blunder.fen);
        const rawM = parseUciMove(blunder.playedMove);
        const stdUci = CASTLING_NORMALIZE[blunder.playedMove] ?? blunder.playedMove;
        const stdM = parseUciMove(stdUci);
        const result = chess.move({ from: stdM.from, to: stdM.to, promotion: stdM.promotion });
        if (result) {
          preplay = {
            afterFen: chess.fen(),
            lastMove: [rawM.from, rawM.to],
            from: rawM.from,
            to: rawM.to,
          };
        }
      } catch (err) {
        console.warn('[training] blunder rejected by preplay validator', {
          id: blunder.id,
          fen: blunder.fen,
          playedMove: blunder.playedMove,
          err,
        });
        preplay = null;
      }
    }

    if (!game && gamePromise) void patchGameWhenLoaded(gamePromise, blunder, sequenceToken);

    if (preplay) {
      set({
        phase: 'reviewing',
        openingIntro: null,
        openingVerdict: null,
        practiceDueAt: null,
        fen: preplay.afterFen,
        orientation: playerSide,
        movableFor: null,
        lastMove: preplay.lastMove,
        shapes: [{ orig: toKey(preplay.from), dest: toKey(preplay.to), brush: 'red' }],
        blunderSan,
        game,
        currentContext,
        pendingTryAgain,
        drillPlies,
        drillPly: 0,
        userMovesRequired,
        stepFeedback: null,
        sequenceToken,
        playedMovesFromBlunder: [blunder.playedMove],
        refutationMoves: [],
        refutationPairs: [],
        activeRefutationIndex: 0,
        postCorrectMoves: [],
        postCorrectPairs: [],
        activePostCorrectIndex: null,
        solutionMoves: [],
        solutionPairs: [],
        answerWhy: null,
        activeSolutionIndex: null,
        incorrectFeedback: null,
        livePlayedEval: null,
        showWhatYouPlayed: false,
        hintLevel: 0,
      });

      const refutation = await computeOriginalRefutation(blunder, blunderSan, currentContext);
      if (refutation && get().sequenceToken === sequenceToken) {
        set({
          refutationMoves: refutation.movesPlusFirst,
          refutationPairs: refutation.pairs,
          activeRefutationIndex: 0,
        });
      }
    } else {
      // Opening drills play the user's own game up to the position first
      // (the kind is revealed here on purpose: an opening is obvious from
      // the move number anyway). Only on the first showing this session —
      // a retry or requeue goes straight to the prompt.
      const openingIntro =
        blunder.kind === 'opening' && game && !get().interactedBlunderIds.has(blunder.id)
          ? introLineTo(parseGame(game.pgn), blunder.fen)
          : null;
      set({
        phase: openingIntro ? 'introducing' : 'solving',
        fen: openingIntro ? openingIntro.fens[0] : blunder.fen,
        orientation: playerSide,
        movableFor: openingIntro ? null : playerSide,
        lastMove: null,
        openingIntro,
        openingVerdict: null,
        practiceDueAt: null,
        shapes: [],
        blunderSan,
        game,
        currentContext,
        pendingTryAgain,
        drillPlies,
        drillPly: 0,
        userMovesRequired,
        stepFeedback: null,
        sequenceToken,
        playedMovesFromBlunder: [],
        refutationMoves: [],
        refutationPairs: [],
        activeRefutationIndex: null,
        postCorrectMoves: [],
        postCorrectPairs: [],
        activePostCorrectIndex: null,
        solutionMoves: [],
        solutionPairs: [],
        answerWhy: null,
        activeSolutionIndex: null,
        incorrectFeedback: null,
        livePlayedEval: null,
        showWhatYouPlayed: false,
        hintLevel: 0,
      });
    }
  },

  proceedFromReview: () => {
    const { blunders, currentIndex } = get();
    const blunder = blunders[currentIndex];
    if (!blunder) return;
    const playerSide = drillSide(blunder);
    set({
      phase: 'solving',
      fen: blunder.fen,
      orientation: playerSide,
      movableFor: playerSide,
      lastMove: null,
      shapes: [],
      drillPly: 0,
      stepFeedback: null,
      playedMovesFromBlunder: [],
      refutationMoves: [],
      refutationPairs: [],
      activeRefutationIndex: null,
      postCorrectMoves: [],
      postCorrectPairs: [],
      activePostCorrectIndex: null,
      incorrectFeedback: null,
      livePlayedEval: null,
      showWhatYouPlayed: false,
      hintLevel: 0,
    });
  },

  processMove: async (move) => {
    const state = get();
    if (state.phase !== 'solving' || state.evaluating) return;
    const blunder = state.blunders[state.currentIndex];
    if (!blunder) return;

    const { drillPlies, drillPly, sequenceToken } = state;
    const isStep0 = drillPly === 0;
    // Position being solved: the blunder FEN with the sequence so far applied.
    const stepFen = isStep0 ? blunder.fen : replayFen(blunder.fen, drillPlies.slice(0, drillPly));
    if (!stepFen) return;
    const isLastStep = drillPly >= drillPlies.length - 1;
    const playerSide = drillSide(blunder);

    const uci = moveToUci(move);
    const isRepeatedBlunder = isStep0 && uci === blunder.playedMove;
    const expectedRaw = drillPlies[drillPly] ?? null;
    const expected = expectedRaw ? (CASTLING_NORMALIZE[expectedRaw] ?? expectedRaw) : null;
    const matchesExpected =
      expected !== null && (uci === expected || (CASTLING_NORMALIZE[uci] ?? uci) === expected);
    // Step 0 also accepts every stored alternative first move; later steps
    // demand the line's move (or an engine-approved deviation, below).
    let isCorrect = matchesExpected || (isStep0 && isCorrectMove(blunder, uci));

    // Apply move locally to compute next FEN. chess.js v1 throws on illegal
    // moves; treat any throw as "no-op" and snap the board back to the
    // current FEN (chessground may briefly display the bad piece position
    // after a drag, e.g. from a stale dests/animation race).
    const chess = new Chess(stepFen);
    let result;
    try {
      result = chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    } catch (err) {
      console.warn('[training] processMove rejected illegal move', {
        fen: stepFen,
        move,
        err,
      });
      set({ fen: state.fen, lastMove: state.lastMove });
      return;
    }
    const newFen = chess.fen();

    set({
      fen: newFen,
      lastMove: [move.from, move.to],
      movableFor: null,
      shapes: [],
      showWhatYouPlayed: false,
    });

    let chancesLost: number | null = null;
    let playedPv: string[] | null = null;
    // Live swing for the move just played (before = best-move reference eval,
    // after = raw scoreCp of the played move, same convention as
    // blunder.evalBefore/evalAfter) — distinct from the original blunder's
    // stored swing so the feedback screen can show the right one for "Your try".
    let livePlayedEval: { before: number; after: number; san?: string } | null = null;
    // An engine-approved deviation from the stored line completes the drill
    // early — its continuation is unknown, so there is nothing left to solve.
    // Another stored answer than the line's first move: the line's replies
    // belong to the other move, so it completes the drill like a deviation.
    let acceptedDeviation = isCorrect && !matchesExpected;

    // On-the-fly engine verification for non-stored moves. The reference eval
    // works at any step: a PV nominally preserves the root eval, so
    // correctMoves[0].eval is the bar the user's position must stay within.
    if (!isCorrect && blunder.correctMoves.length > 0) {
      set({ evaluating: true });
      try {
        const sf = await getStockfish();
        const ev = await sf.evaluatePositionFull(newFen, 18);
        playedPv = ev.principalVariation;
        const bestEval = blunder.correctMoves[0].eval;
        const bestWinPct = winPercent(bestEval);
        const moveWinPct = winPercent(-ev.scoreCp);
        chancesLost = bestWinPct - moveWinPct;
        livePlayedEval = { before: bestEval, after: ev.scoreCp, san: result.san };
        if (Math.abs(chancesLost) <= 5) {
          isCorrect = true;
          acceptedDeviation = true;
          // correctMoves are alternative *first* moves — only step-0 finds persist.
          if (isStep0) {
            const newCorrect: CorrectMove = { move: uci, eval: -ev.scoreCp };
            const updated = [...blunder.correctMoves];
            if (!updated.some((cm) => cm.move === uci)) updated.push(newCorrect);
            blunder.correctMoves = updated;
            void supabaseService
              .appendCorrectMove(blunder.id, updated)
              .catch((err) => notePersistFailure('appendCorrectMove', err));
          }
        }
      } catch {
        /* engine optional */
      } finally {
        set({ evaluating: false });
      }
    }

    // "Good but not best" — chancesLost in (5, 10). Engine classifies as 'good'
    // but it didn't pass the on-the-fly accept rule (≤5%). Treat as a no-op
    // gentle nudge: show feedback so the user can keep looking, but DON'T touch
    // any SR counters, the cycle, lastDrillFailed, session totals, or Supabase.
    // Also doesn't count as an "attempt" — the next move is still first-attempt.
    if (
      !isCorrect &&
      chancesLost !== null &&
      chancesLost < inaccuracyThresholdPercent
    ) {
      if (!isStep0) {
        // Mid-sequence: snap the board back to the step position and keep
        // solving — the incorrect-phase retry flow would restart the sequence.
        const prevReply = parseUciMove(
          CASTLING_NORMALIZE[drillPlies[drillPly - 1]] ?? drillPlies[drillPly - 1],
        );
        set((s) => ({
          fen: stepFen,
          lastMove: [prevReply.from, prevReply.to],
          movableFor: playerSide,
          shapes: [],
          interactedBlunderIds: new Set(s.interactedBlunderIds).add(blunder.id),
          stepFeedback: 'Good move, but keep looking for the best one',
        }));
        return;
      }
      set((s) => ({
        phase: 'incorrect',
        pendingTryAgain: false,
        interactedBlunderIds: new Set(s.interactedBlunderIds).add(blunder.id),
        shapes: [],
        playedRefutationMoves: [],
        playedRefutationPairs: [],
        activePlayedRefutationIndex: null,
        incorrectRequeue: false,
        incorrectFeedback: {
          message: currentT()('train.store.keepLooking'),
          tone: 'success',
        },
        livePlayedEval,
        playedMovesFromBlunder: [uci],
      }));
      return;
    }

    // Correct on an intermediate step: no SR/session writes — auto-play the
    // opponent's reply after a beat and prompt for the next move. An accepted
    // deviation skips this (the stored line no longer applies) and finishes
    // the drill below instead.
    if (isCorrect && !isLastStep && !acceptedDeviation) {
      const playedSoFar = [...drillPlies.slice(0, drillPly), uci];
      set((s) => ({
        shapes: [{ orig: toKey(move.from), dest: toKey(move.to), brush: 'green' }],
        interactedBlunderIds: new Set(s.interactedBlunderIds).add(blunder.id),
        pendingTryAgain: false,
        // The player's side stays movable through the reply's beat: it is the
        // opponent's turn, so a drag queues a premove (walkthrough F6).
        movableFor: playerSide,
        stepFeedback: 'Correct — keep going',
        playedMovesFromBlunder: playedSoFar,
      }));
      setTimeout(() => {
        const cur = get();
        if (cur.sequenceToken !== sequenceToken || cur.phase !== 'solving') return;
        const replyRaw = drillPlies[drillPly + 1];
        const replyFen = replayFen(blunder.fen, drillPlies.slice(0, drillPly + 2));
        if (!replyFen) {
          // The stored line doesn't replay: the move was right, so finish the
          // drill rather than leave it waiting on a reply.
          set({ drillPlies: drillPlies.slice(0, drillPly + 1), stepFeedback: null, fen: stepFen, movableFor: playerSide });
          void get().processMove(move);
          return;
        }
        const reply = parseUciMove(CASTLING_NORMALIZE[replyRaw] ?? replyRaw);
        set({
          fen: replyFen,
          lastMove: [reply.from, reply.to],
          movableFor: playerSide,
          shapes: [],
          drillPly: drillPly + 2,
          stepFeedback: null,
          hintLevel: 0,
          playedMovesFromBlunder: drillPlies.slice(0, drillPly + 2),
        });
      }, 450);
      return;
    }

    const firstAttemptRecalled = isCorrect;
    const isFirstAttempt = !state.attemptedBlunderIds.has(blunder.id);

    if (isCorrect) {
      const cycleBefore = blunder.cycleNumber;
      const srOutcome = applyDrillResult(blunder, { success: true, isFirstAttempt }, { trackWrite: trackDrillWrite });
      track('drill_completed', { ...drillProps(blunder), correct: true, first_attempt: isFirstAttempt, hint_level: state.hintLevel });

      const playedSequence = [...drillPlies.slice(0, drillPly), uci];
      // The swing panel describes the user's own move once solved: the live
      // engine check for an accepted deviation, else the stored first-move
      // eval (step 0 only — later steps have no per-move evals).
      const storedHit = isStep0 ? blunder.correctMoves.find((cm) => sameUci(cm.move, uci)) : undefined;
      const correctPlayedEval =
        livePlayedEval ??
        (storedHit && blunder.correctMoves[0]
          ? { before: blunder.correctMoves[0].eval, after: -storedHit.eval, san: result.san }
          : null);
      const openingVerdict =
        blunder.kind === 'opening' ? openingVerdictFor(blunder, uci, result.san) : null;
      set((s) => {
        const nextAttempted = isFirstAttempt
          ? new Set(s.attemptedBlunderIds).add(blunder.id)
          : s.attemptedBlunderIds;
        return {
          phase: 'correct',
          openingVerdict,
          practiceDueAt: srOutcome.practice ? blunder.nextDrillAt : null,
          pendingTryAgain: false,
          interactedBlunderIds: new Set(s.interactedBlunderIds).add(blunder.id),
          totalCorrect: isFirstAttempt && firstAttemptRecalled ? s.totalCorrect + 1 : s.totalCorrect,
          totalAttempted: isFirstAttempt ? s.totalAttempted + 1 : s.totalAttempted,
          ...goalCounts(s, blunder, isFirstAttempt, firstAttemptRecalled),
          attemptedBlunderIds: nextAttempted,
          ...logFirst(s, blunder, isFirstAttempt, true),
          ...(isFirstAttempt || s.missStreak > 0 || s.hintLevel >= 2 ? {} : { fixedIds: new Set(s.fixedIds).add(blunder.id) }),
          ...boxCounts(s, blunder, cycleBefore),
          shapes: [{ orig: toKey(move.from), dest: toKey(move.to), brush: 'green' }],
          incorrectFeedback: null,
          livePlayedEval: correctPlayedEval,
          stepFeedback: null,
          playedMovesFromBlunder: playedSequence,
          // Keep refutationMoves/refutationPairs: the correct phase now shows
          // the original blunder's refutation (already loaded in reveal mode,
          // fetched below otherwise). Reset to the post-attempt board view.
          activeRefutationIndex: null,
          postCorrectMoves: [],
          postCorrectPairs: [],
          activePostCorrectIndex: null,
        };
      });

      const afterCorrect = get();
      if (afterCorrect.sessionId) {
        trackDrillWrite(
          supabaseService.updateTrainingSession(afterCorrect.sessionId, {
            blundersAttempted: afterCorrect.goalAttempted,
            blundersCorrect: afterCorrect.goalCorrect,
          })
            .catch((err) => notePersistFailure('updateTrainingSession (correct)', err)),
        );
      }
      if (!afterCorrect.streakApplied && afterCorrect.streakSnapshot) {
        set({ streakApplied: true });
        void applyStreakUpdate(afterCorrect.streakSnapshot);
      }

      // Engine continuation from the post-correct position. The panel's line
      // starts with the sequence the user actually played (one move in the
      // single-move drill) and continues with the engine's PV from its end.
      try {
        const sf = await getStockfish();
        const ev = await sf.evaluatePositionFull(newFen, 18);
        const firstUci = playedSequence[0];
        const firstSan = playedSequence.length === 1 ? result.san : sanFromUci(blunder.fen, firstUci);
        const fenAfterFirst = replayFen(blunder.fen, [firstUci]) ?? newFen;
        const pvMoves = buildLineMoves(fenAfterFirst, [
          ...playedSequence.slice(1),
          ...ev.principalVariation,
        ]);
        const { pairs, movesPlusCorrect, startsWithWhite } = buildPostCorrectPairs(
          blunder.fen,
          firstSan,
          firstUci,
          pvMoves,
        );
        set({
          postCorrectMoves: movesPlusCorrect,
          postCorrectPairs: pairs,
          activePostCorrectIndex: 0,
          postCorrectStartsWithWhite: startsWithWhite,
        });
      } catch {
        /* leave empty */
      }

      // Post-attempt reveal: load the original blunder's refutation (no-op if
      // the review step already fetched it). Sequenced after the continuation
      // eval so the panel the user sees first isn't delayed.
      void get().ensureBlunderRefutation();
    } else {
      const missOutcome = applyDrillResult(blunder, { success: false, isFirstAttempt }, { trackWrite: trackDrillWrite });
      track('drill_completed', { ...drillProps(blunder), correct: false, first_attempt: isFirstAttempt, hint_level: state.hintLevel });

      let feedback: IncorrectFeedback;
      if (isRepeatedBlunder) {
        feedback = { message: currentT()('train.store.gameMove'), tone: 'danger' };
      } else if (chancesLost !== null) {
        const cl = classify(chancesLost);
        feedback =
          cl === 'blunder'
            ? { message: currentT()('train.store.blunder'), tone: 'danger' }
            : cl === 'mistake'
              ? { message: currentT()('train.store.mistake'), tone: 'warning' }
              : { message: currentT()('train.store.inaccuracy'), tone: 'info' };
      } else {
        feedback = { message: currentT()('train.store.incorrect'), tone: 'danger' };
      }

      // Engine refutation of the move the user just played — the PV from the
      // position after their move is exactly why it fails. Anchored at the
      // step position, so a mid-sequence fail shows the right move number.
      const stepMoveNumber = isStep0
        ? blunder.moveNumber
        : Number.parseInt(stepFen.split(' ')[5] ?? '1', 10);
      const playedRefutation =
        playedPv && playedPv.length > 0
          ? buildRefutationPairs({
              fen: stepFen,
              moveNumber: stepMoveNumber,
              sideToMove: blunder.sideToMove,
              firstSan: result.san,
              firstUci: uci,
              tag: (chancesLost !== null ? classify(chancesLost) : 'blunder').toUpperCase(),
              pvMoves: buildLineMoves(newFen, playedPv),
            })
          : null;
      const solutionPlies = drillPlies.slice(drillPly);
      const solution = buildSolutionLine({
        stepFen,
        plies:
          solutionPlies.length > 0
            ? solutionPlies
            : blunder.correctMoves[0]?.move
              ? [blunder.correctMoves[0].move]
              : [],
        moveNumber: stepMoveNumber,
        sideToMove: blunder.sideToMove,
      });

      // One plain sentence each (2026-12-31 audit): what the reply does to the
      // move just played, and what the answer wins.
      const tr = currentT();
      const [wrongMove] = lineFromUci(stepFen, [uci]);
      if (wrongMove) {
        feedback = {
          ...feedback,
          why: refutationText(refutationFact({ fenBefore: stepFen, wrong: wrongMove, line: playedPv ? lineFromUci(newFen, playedPv.slice(0, 4)) : [] }), tr),
        };
      }
      const answerPlies = solutionPlies.length > 0 ? solutionPlies : blunder.correctMoves[0]?.move ? [blunder.correctMoves[0].move] : [];
      const answerWhy = answerText(answerFact(stepFen, lineFromUci(stepFen, answerPlies.slice(0, 4))), tr);

      const afterIncorrect = get();
      if (afterIncorrect.sessionId && isFirstAttempt && countsTowardGoal(blunder)) {
        trackDrillWrite(
          supabaseService.updateTrainingSession(afterIncorrect.sessionId, {
            blundersAttempted: afterIncorrect.goalAttempted + 1,
            blundersCorrect: afterIncorrect.goalCorrect + (firstAttemptRecalled ? 1 : 0),
          })
            .catch((err) => notePersistFailure('updateTrainingSession (incorrect)', err)),
        );
      }

      set((s) => {
        const nextAttempted = isFirstAttempt
          ? new Set(s.attemptedBlunderIds).add(blunder.id)
          : s.attemptedBlunderIds;
        return {
          phase: 'incorrect',
          // An early miss is practice too: mastery stays where it was.
          practiceDueAt: missOutcome.practice ? blunder.nextDrillAt : null,
          pendingTryAgain: false,
          interactedBlunderIds: new Set(s.interactedBlunderIds).add(blunder.id),
          totalCorrect: isFirstAttempt && firstAttemptRecalled ? s.totalCorrect + 1 : s.totalCorrect,
          totalAttempted: isFirstAttempt ? s.totalAttempted + 1 : s.totalAttempted,
          ...goalCounts(s, blunder, isFirstAttempt, firstAttemptRecalled),
          attemptedBlunderIds: nextAttempted,
          ...logFirst(s, blunder, isFirstAttempt, false),
          missStreak: s.missStreak + 1,
          shapes: [],
          incorrectRequeue: true,
          lastAttemptWasFirst: isFirstAttempt,
          incorrectFeedback: feedback,
          livePlayedEval,
          stepFeedback: null,
          playedRefutationMoves: playedRefutation ? playedRefutation.movesPlusFirst : [],
          playedRefutationPairs: playedRefutation ? playedRefutation.pairs : [],
          activePlayedRefutationIndex: playedRefutation ? 0 : null,
          solutionMoves: solution ? solution.movesPlusFirst : [],
          solutionPairs: solution ? solution.pairs : [],
          answerWhy,
          activeSolutionIndex: null,
          playedMovesFromBlunder: [...drillPlies.slice(0, drillPly), uci],
        };
      });

      // Post-attempt reveal of the original blunder's refutation (no-op when
      // the review step already fetched it).
      void get().ensureBlunderRefutation();
    }
  },

  completeExternalDrill: (opts) => {
    const state = get();
    if (state.phase !== 'solving') return;
    const blunder = state.blunders[state.currentIndex];
    if (!blunder) return;

    const isFirstAttempt = !state.attemptedBlunderIds.has(blunder.id);
    const cycleBefore = blunder.cycleNumber;
    const srOutcome = applyDrillResult(
      blunder,
      { success: opts.success, isFirstAttempt },
      { trackWrite: trackDrillWrite },
    );
    track('drill_completed', { ...drillProps(blunder), correct: opts.success, first_attempt: isFirstAttempt });

    set((s) => {
      const nextAttempted = isFirstAttempt
        ? new Set(s.attemptedBlunderIds).add(blunder.id)
        : s.attemptedBlunderIds;
      return {
        phase: opts.success ? 'correct' : 'incorrect',
        practiceDueAt: srOutcome.practice ? blunder.nextDrillAt : null,
        pendingTryAgain: false,
        interactedBlunderIds: new Set(s.interactedBlunderIds).add(blunder.id),
        totalCorrect: isFirstAttempt && opts.success ? s.totalCorrect + 1 : s.totalCorrect,
        totalAttempted: isFirstAttempt ? s.totalAttempted + 1 : s.totalAttempted,
        ...goalCounts(s, blunder, isFirstAttempt, opts.success),
        attemptedBlunderIds: nextAttempted,
        ...logFirst(s, blunder, isFirstAttempt, opts.success),
        ...(opts.success && !isFirstAttempt ? { fixedIds: new Set(s.fixedIds).add(blunder.id) } : {}),
        ...boxCounts(s, blunder, cycleBefore),
        shapes: [],
        incorrectRequeue: true,
        lastAttemptWasFirst: isFirstAttempt,
        incorrectFeedback: opts.success
          ? null
          : (opts.feedback ?? { message: currentT()('train.store.incorrect'), tone: 'danger' }),
        livePlayedEval: null,
        stepFeedback: null,
      };
    });

    const after = get();
    if (after.sessionId) {
      trackDrillWrite(
        supabaseService.updateTrainingSession(after.sessionId, {
          blundersAttempted: after.goalAttempted,
          blundersCorrect: after.goalCorrect,
        })
          .catch((err) => notePersistFailure('updateTrainingSession (external)', err)),
      );
    }
    if (!after.streakApplied && after.streakSnapshot) {
      set({ streakApplied: true });
      void applyStreakUpdate(after.streakSnapshot);
    }
  },

  markExternalAttempt: () => {
    const state = get();
    if (state.phase !== 'solving') return;
    const blunder = state.blunders[state.currentIndex];
    if (!blunder || state.attemptedBlunderIds.has(blunder.id)) return;
    set((s) => ({
      totalAttempted: s.totalAttempted + 1,
      ...goalCounts(s, blunder, true, false),
      attemptedBlunderIds: new Set(s.attemptedBlunderIds).add(blunder.id),
      ...logFirst(s, blunder, true, false),
    }));
  },

  advance: () => {
    const { phase } = get();
    if (phase !== 'correct' && phase !== 'revealed') return;
    if (phase === 'revealed' && !get().answerPlayed) return;
    // A miss (or a shown move) comes back later, as a fresh try.
    missStreakFor = null;
    set((s) => ({ blunders: withReturn(s), currentIndex: s.currentIndex + 1, phase: 'loading' }));
    const { currentIndex, blunders } = get();
    if (currentIndex >= blunders.length) {
      set(finished(get()));
      return;
    }
    void get().loadCurrentBlunder();
  },

  skipCurrent: () => {
    if (get().phase !== 'solving') return;
    if (Date.now() - drillShownAt < DOUBLE_PRESS_GUARD_MS) return;
    set((s) => ({ currentIndex: s.currentIndex + 1, phase: 'loading' }));
    const { currentIndex, blunders } = get();
    if (currentIndex >= blunders.length) {
      set(finished(get()));
      return;
    }
    void get().loadCurrentBlunder();
  },

  retry: () => {
    const s = get();
    if (s.phase !== 'incorrect') return;
    const blunder = s.blunders[s.currentIndex];
    if (blunder && s.incorrectRequeue && s.missStreak >= DRILL_TRIES) {
      // The third miss: the answer, on the position that was missed. The
      // first attempt already went through applyDrillResult; nothing else counts.
      const first = s.solutionMoves[0] ?? null;
      set({
        phase: 'revealed',
        // The player plays the answer out before Next (playRevealedAnswer).
        movableFor: first ? (new Chess(first.fenBefore).turn() === 'w' ? 'white' : 'black') : null,
        answerPlayed: !first,
        fen: first?.fenBefore ?? blunder.fen,
        lastMove: null,
        shapes: [],
        incorrectFeedback: null,
        stepFeedback: null,
        hintLevel: 0,
        showWhatYouPlayed: false,
        playedRefutationMoves: [],
        playedRefutationPairs: [],
        activePlayedRefutationIndex: null,
        openingVerdict:
          blunder.kind === 'opening' && first ? openingVerdictFor(blunder, first.uci, first.san) : null,
      });
      if (first) get().selectSolutionIndex(-1);
      return;
    }
    set({ phase: 'loading' });
    void get().loadCurrentBlunder();
  },

  requeueAndAdvance: () => {
    if (get().phase !== 'incorrect') return;
    missStreakFor = null;
    set((s) => ({ blunders: withReturn(s), currentIndex: s.currentIndex + 1, phase: 'loading' }));
    void get().loadCurrentBlunder();
  },

  deleteCurrent: async () => {
    const { blunders, currentIndex } = get();
    const target = blunders[currentIndex];
    if (!target) return { ok: false, error: currentT()('train.store.noPosition') };

    // Delete the row first and only drop it from the session if it actually
    // went away. A 0-row delete (e.g. blocked by a row-level policy) reports no
    // error in Supabase, so the position used to vanish from the queue yet
    // reappear next session — exactly the "delete doesn't work" symptom.
    let deleted = 0;
    try {
      deleted = await supabaseService.deleteBlunder(target.id);
    } catch (err) {
      console.error('Failed to delete blunder', err);
      return { ok: false, error: err instanceof Error ? err.message : currentT()('train.deleteFailed') };
    }
    if (deleted === 0) {
      return {
        ok: false,
        error: "That position couldn't be deleted — it may be a permissions issue. Nothing was removed.",
      };
    }

    // Gone for good — refresh derived caches so dashboard/vault counts drop and
    // a future training entry won't replay it.
    queryClient.removeQueries({ queryKey: ['blunders', 'due'] });
    void queryClient.invalidateQueries({ queryKey: ['blunders'], refetchType: 'all' });
    void queryClient.invalidateQueries({ queryKey: ['blunderCounts'], refetchType: 'all' });

    // Drop from the in-session queue. Removing the current item shifts the next
    // one into `currentIndex`, so the index stays put.
    const q = [...get().blunders];
    const idx = get().currentIndex;
    q.splice(idx, 1);
    set({ blunders: q, phase: 'loading' });

    if (get().currentIndex >= get().blunders.length) {
      set(finished(get()));
      return { ok: true };
    }
    void get().loadCurrentBlunder();
    return { ok: true };
  },

  snoozeCurrent: async (days) => {
    const { blunders, currentIndex } = get();
    const target = blunders[currentIndex];
    if (!target) return { ok: false, error: currentT()('train.store.noPosition') };

    let until: Date | null;
    try {
      until = await supabaseService.snoozeBlunder(target.id, days);
    } catch (err) {
      console.error('Failed to snooze blunder', err);
      return { ok: false, error: currentT()('train.snoozeFailed') };
    }
    if (!until) return { ok: false, error: currentT()('train.snoozeFailed') };
    target.nextDrillAt = until;
    track('position_snoozed', { ...drillProps(target), days });

    queryClient.removeQueries({ queryKey: ['blunders', 'due'] });
    void queryClient.invalidateQueries({ queryKey: ['blunders'], refetchType: 'all' });
    void queryClient.invalidateQueries({ queryKey: ['blunderCounts'], refetchType: 'all' });

    // Leave the session: drop it here and any requeued copy further on. The
    // next item shifts into `currentIndex`.
    if (get().blunders[get().currentIndex]?.id !== target.id) return { ok: true, until };
    const idx = get().currentIndex;
    const q = get().blunders.filter((b, i) => i < idx || b.id !== target.id);
    set({ blunders: q, phase: 'loading' });
    if (idx >= q.length) {
      set(finished(get()));
      return { ok: true, until };
    }
    void get().loadCurrentBlunder();
    return { ok: true, until };
  },

  toggleShowWhatYouPlayed: () => set((s) => {
    const showing = !s.showWhatYouPlayed;
    const otherShapes = s.shapes.filter((sh) => sh.brush !== 'red');
    if (!showing) {
      return { showWhatYouPlayed: false, shapes: otherShapes };
    }
    const b = s.blunders[s.currentIndex];
    const uci = b?.playedMove;
    if (!uci || uci.length < 4) {
      return { showWhatYouPlayed: true };
    }
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const playedShape: DrawShape = { orig: toKey(from), dest: toKey(to), brush: 'red' };
    return { showWhatYouPlayed: true, shapes: [...otherShapes, playedShape] };
  }),

  showHint: () => {
    const state = get();
    if (state.phase !== 'solving') return;
    const b = state.blunders[state.currentIndex];
    if (!b) return;
    // Hint the current step's expected move (falls back to the stored best
    // move for legacy single-move rows).
    const uci = state.drillPlies[state.drillPly] ?? b.correctMoves[0]?.move;
    if (!isUciMove(uci)) return;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);

    const playedShapes = state.shapes.filter((sh) => sh.brush === 'red');

    if (state.hintLevel === 0) {
      // Level 1 (which piece) is free — finding the move still earns full credit.
      set({
        hintLevel: 1,
        shapes: [{ orig: toKey(from), brush: 'blue' }, ...playedShapes],
      });
    } else if (state.hintLevel === 1) {
      // Level 2 (the move itself) forfeits the first-attempt credit: the SR
      // ladder stays put and the recall rate isn't credited. Never a fail.
      const isFirstAttempt = !state.attemptedBlunderIds.has(b.id);
      set((s) => ({
        hintLevel: 2,
        shapes: [{ orig: toKey(from), dest: toKey(to), brush: 'blue' }, ...playedShapes],
        ...(isFirstAttempt
          ? {
              totalAttempted: s.totalAttempted + 1,
              ...goalCounts(s, b, true, false),
              attemptedBlunderIds: new Set(s.attemptedBlunderIds).add(b.id),
              ...logFirst(s, b, true, false),
            }
          : {}),
      }));
    }
  },

  selectRefutationIndex: (idx) => {
    const { refutationMoves } = get();
    if (idx < 0 || idx >= refutationMoves.length) return;
    const rm = refutationMoves[idx];
    const chess = new Chess(rm.fenBefore);
    const m = parseUciMove(rm.uci);
    try {
      chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    } catch (err) {
      console.warn('[training] selectRefutationIndex skipped illegal stored move', {
        fenBefore: rm.fenBefore,
        uci: rm.uci,
        err,
      });
      return;
    }
    set({
      fen: chess.fen(),
      lastMove: [m.from, m.to],
      shapes: [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'red' }],
      activeRefutationIndex: idx,
      activePlayedRefutationIndex: null,
      activeSolutionIndex: null,
      activePostCorrectIndex: null,
      playedMovesFromBlunder: refutationMoves.slice(0, idx + 1).map((rm) => rm.uci),
    });
  },

  selectPlayedRefutationIndex: (idx) => {
    const { playedRefutationMoves } = get();
    if (idx < 0 || idx >= playedRefutationMoves.length) return;
    const rm = playedRefutationMoves[idx];
    const chess = new Chess(rm.fenBefore);
    const m = parseUciMove(rm.uci);
    try {
      chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    } catch (err) {
      console.warn('[training] selectPlayedRefutationIndex skipped illegal stored move', {
        fenBefore: rm.fenBefore,
        uci: rm.uci,
        err,
      });
      return;
    }
    set({
      fen: chess.fen(),
      lastMove: [m.from, m.to],
      shapes: [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'red' }],
      activePlayedRefutationIndex: idx,
      activeRefutationIndex: null,
      activeSolutionIndex: null,
      playedMovesFromBlunder: playedRefutationMoves.slice(0, idx + 1).map((rm) => rm.uci),
    });
  },

  playRevealedAnswer: (move) => {
    const { phase, answerPlayed, solutionMoves } = get();
    const first = solutionMoves[0];
    if (phase !== 'revealed' || answerPlayed || !first) return;
    const uci = moveToUci(move);
    const want = CASTLING_NORMALIZE[first.uci] ?? first.uci;
    if (uci !== first.uci && (CASTLING_NORMALIZE[uci] ?? uci) !== want) {
      // Only the answer counts: a fresh shapes array re-syncs the board.
      set((s) => ({ shapes: [...s.shapes] }));
      return;
    }
    get().selectSolutionIndex(0);
    set({ answerPlayed: true, movableFor: null });
  },

  selectSolutionIndex: (idx) => {
    const { solutionMoves } = get();
    if (idx < -1 || idx >= solutionMoves.length) return;
    if (idx === -1) {
      // The missed position itself, with the best move drawn as the answer.
      const first = solutionMoves[0];
      if (!first) return;
      const m = parseUciMove(first.uci);
      set({
        fen: first.fenBefore,
        lastMove: null,
        shapes: [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'green' }],
        activeSolutionIndex: -1,
        activePlayedRefutationIndex: null,
        activeRefutationIndex: null,
      });
      return;
    }
    const sm = solutionMoves[idx];
    const chess = new Chess(sm.fenBefore);
    const m = parseUciMove(sm.uci);
    try {
      chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    } catch (err) {
      console.warn('[training] selectSolutionIndex skipped illegal stored move', {
        fenBefore: sm.fenBefore,
        uci: sm.uci,
        err,
      });
      return;
    }
    set({
      fen: chess.fen(),
      lastMove: [m.from, m.to],
      shapes: [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'green' }],
      activeSolutionIndex: idx,
      activePlayedRefutationIndex: null,
      activeRefutationIndex: null,
    });
  },

  selectPostCorrectIndex: (idx) => {
    const { postCorrectMoves, blunders, currentIndex } = get();
    if (idx < -1 || idx >= postCorrectMoves.length) return;
    if (idx === -1) {
      const blunder = blunders[currentIndex];
      if (!blunder) return;
      set({
        fen: blunder.fen,
        lastMove: null,
        shapes: [],
        activePostCorrectIndex: -1,
        activeRefutationIndex: null,
        playedMovesFromBlunder: [],
      });
      return;
    }
    const rm = postCorrectMoves[idx];
    const chess = new Chess(rm.fenBefore);
    const m = parseUciMove(rm.uci);
    try {
      chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    } catch (err) {
      console.warn('[training] selectPostCorrectIndex skipped illegal stored move', {
        fenBefore: rm.fenBefore,
        uci: rm.uci,
        err,
      });
      return;
    }
    set({
      fen: chess.fen(),
      lastMove: [m.from, m.to],
      shapes: [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'green' }],
      activePostCorrectIndex: idx,
      activeRefutationIndex: null,
      playedMovesFromBlunder: postCorrectMoves.slice(0, idx + 1).map((rm) => rm.uci),
    });
  },
}));
