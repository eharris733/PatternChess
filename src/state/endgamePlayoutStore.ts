import { create } from 'zustand';
import { Chess } from 'chess.js';
import {
  AdjudicationRules,
  engineAcceptsDraw,
  engineResigns,
  judgeTerminal,
  judgeUserMove,
  DEAD_LEVEL_CP,
  DEAD_LEVEL_MOVES,
  WIN_HOLD_PCT,
  playoutStartProblem,
  resignationAllowed,
  PlayoutStartProblem,
  PlayoutTarget,
  TerminalKind,
  terminalState,
} from '../chess/adjudication';
import { cpForColor, winPercent, roundedChancesLost } from '../chess/winningChances';
import { uciToSan } from '../chess/moveUtils';
import { getOpponentStockfish, stopOpponentSearch } from '../hooks/useStockfish';
import type { PositionEval, SmartEvalOptions } from '../stockfish/stockfishWorkerClient';
import { supabaseService } from '../services/supabaseService';

/**
 * - `solving`: user to move. The board is live as soon as the FEN is set —
 *   the reference eval for this position may still be in flight (`refPending`).
 * - `judging`: the user's move is on the board and the engine is scoring it.
 * - `thinking`: the move passed; the engine is choosing its reply.
 * - `unplayable`: the start position can't be played (see `unplayable` for
 *   why); the board stays static and the caller offers a way on.
 */
export type PlayoutPhase =
  | 'idle'
  | 'solving'
  | 'judging'
  | 'thinking'
  | 'passed'
  | 'failed'
  | 'unplayable';

/**
 * Whether the board takes input: a move while it's the user's turn, a premove
 * while the engine judges or replies.
 */
export function canPlayOrPremove(phase: PlayoutPhase): boolean {
  return phase === 'solving' || phase === 'judging' || phase === 'thinking';
}

export interface PlayoutSlip {
  fenBefore: string;
  /** Full-move number of the position the slip was played from. */
  moveNumber: number;
  playedUci: string;
  playedSan: string | null;
  bestUci: string;
  bestSan: string | null;
  /** Winning chances lost by the slip (percent, user perspective). Null on terminal fails. */
  chancesLost: number | null;
  /** Engine PV from the position AFTER the slip — why the move fails. */
  refutationPv: string[];
  /** Hold progress at the moment of the slip, restored by retry('slip'). */
  heldStreakAtSlip: number;
  /** The win slipped earlier and the play-out then stayed dead level (walkthrough F8). */
  drawnOut?: boolean;
  userMovesPlayedAtSlip: number;
  /** Reference eval of `fenBefore`, so retry('slip') needs no fresh engine call. */
  refEvalAtSlip: PositionEval | null;
  /** Eval after the slip, side to move (the opponent); null on terminal fails. */
  evalAfterSlip: number | null;
  /** History length at the slip, so retry('slip') keeps take-back working. */
  historyLenAtSlip: number;
}

export type SlipLogStatus = 'idle' | 'unavailable' | 'saving' | 'saved' | 'error';

/** How an adjudicated success came about (copy only): a hold streak, a resignation, or an accepted draw. */
export type PlayoutAdjudication = 'held' | 'resigned' | 'drawAccepted';

export interface PlayoutResult {
  success: boolean;
  /** The player took back a move during this play-out (it counts as practice). */
  tookBack: boolean;
  slip: PlayoutSlip | null;
  /** How the play-out ended, for feedback copy. */
  ending: 'terminal' | 'adjudicated' | 'slip';
  terminal: TerminalKind | null;
}

export interface PlayoutStartOptions {
  startFen: string;
  userColor: 'white' | 'black';
  target: PlayoutTarget;
  /** Game the position traces back to; stamped onto logged slips. */
  sourceGameId: string | null;
  /** Hold-N-moves (training queue) or play-to-the-finish (Endgames tab). */
  rules: AdjudicationRules;
  /**
   * Offer take-back (Endgames tab only). It works at any moment of the user's
   * turn or the opponent's, and a play-out with one counts as practice
   * (`PlayoutResult.tookBack`).
   */
  allowTakeBack?: boolean;
  /**
   * Who plays the other side. Absent: full-strength Stockfish replies (the
   * training queue). The Endgames tab passes a Play bot (endgameBot.ts); the
   * engine then only judges. A failing bot falls back to the engine reply.
   */
  opponent?: OpponentMover;
  onFinish?: (result: PlayoutResult) => void;
}

/** The opponent's reply (UCI) given every FEN since the play-out began. */
export type OpponentMover = (fens: readonly string[], chess: Chess) => Promise<string>;

export interface BoardMove {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}

/** Snapshot of a user-to-move position, pushed before each user move. */
export interface PlayoutHistoryEntry {
  fen: string;
  /** Highlight shown at that position (the previous engine reply). */
  lastMove: [string, string] | null;
  /** Cached reference eval; patched in once a still-pending eval lands. */
  refEval: PositionEval | null;
  heldStreak: number;
  userMovesPlayed: number;
  /** Repetition-tracker truncation point. */
  positionKeysLen: number;
}

interface EndgamePlayoutState {
  phase: PlayoutPhase;
  fen: string;
  startFen: string;
  userColor: 'white' | 'black';
  target: PlayoutTarget;
  rules: AdjudicationRules;
  lastMove: [string, string] | null;
  heldStreak: number;
  /** Hold target in hold mode; null when playing to the finish. */
  holdTarget: number | null;
  userMovesPlayed: number;
  /** Timed eval of the current user-to-move position (stm = user). */
  refEval: PositionEval | null;
  /** True while the reference eval for the current position is still running. */
  refPending: boolean;
  /**
   * A move queued while the engine judges or replies (premove). It is played
   * as soon as the user is to move again, if it is still legal.
   */
  premove: BoardMove | null;
  slip: PlayoutSlip | null;
  terminal: TerminalKind | null;
  /** Set when the play-out passed by adjudication (no terminal position). */
  adjudication: PlayoutAdjudication | null;
  engineError: string | null;
  /** Opt-in "add to training queue" state for the current slip. */
  slipLog: SlipLogStatus;
  history: PlayoutHistoryEntry[];
  allowTakeBack: boolean;
  /** The player took back a move in this play-out (reset by start / retry('start')). */
  tookBack: boolean;
  /** Why the start position can't be played; set only in phase `unplayable`. */
  unplayable: PlayoutStartProblem | null;

  start: (opts: PlayoutStartOptions) => Promise<void>;
  processMove: (move: BoardMove) => Promise<void>;
  queuePremove: (move: BoardMove) => void;
  clearPremove: () => void;
  retry: (from: 'start' | 'slip') => Promise<void>;
  /**
   * Rewind to the position before the user's last move: during the user's
   * turn (the move and the reply), while it is judged, or while the opponent
   * thinks (in-flight work is stopped and its result ignored).
   */
  takeBack: () => void;
  /** Insert the current slip into the blunders table as an endgame-kind SR item. */
  logSlip: () => Promise<void>;
  reset: () => void;
}

// Monotonic staleness guard — engine replies are async and slow, so every await
// re-checks the token before mutating state (same pattern as trainingStore's
// sequenceToken, which uses it for its fixed 450ms reply timer).
let nextToken = 0;
let activeToken = 0;
let activeOpts: PlayoutStartOptions | null = null;

// Endgame budgets are short and time-capped (2026-12-08: long thinks were the
// trainer's biggest source of rage clicks). The depth cap (50) is only a
// backstop that lets trivial endings return early.
//
// The ref eval (hint + "before" score) runs while the user thinks; when they
// move first it is stopped where it is. The judge blocks the board, so it is
// short; the transposition table is warm from the ref search. There is no
// second look: every start is over +1, so the fail rule is simply a negative
// score, and the hinted move never fails.
export const REF_EVAL_OPTS: SmartEvalOptions = { movetimeMs: 2500, maxDepth: 50, pvMoves: 10 };
export const JUDGE_EVAL_OPTS: SmartEvalOptions = { movetimeMs: 1500, maxDepth: 50, pvMoves: 10 };
// We want the engine's best move for the reply, not a long think.
export const REPLY_OPTS: SmartEvalOptions = { movetimeMs: 800, maxDepth: 24, pvMoves: 5 };

/** Pause before a queued premove is played, so the reply registers first. */
const PREMOVE_DELAY_MS = 150;

/** A premove onto the last rank by a pawn promotes to a queen. */
function needsPromotion(fen: string, move: BoardMove): 'q' | undefined {
  try {
    const piece = new Chess(fen).get(move.from as Parameters<Chess['get']>[0]);
    if (piece?.type === 'p' && (move.to[1] === '8' || move.to[1] === '1')) return 'q';
  } catch {
    /* fall through */
  }
  return undefined;
}

function fullmoveFromFen(fen: string): number {
  return Number.parseInt(fen.split(' ')[5] ?? '1', 10) || 1;
}

/** Board + side to move + castling + en passant — what threefold repetition compares. */
function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

// Every position committed to the board (start, after each user move, after
// each reply), as full FENs — chess.js built from a bare FEN can't see
// repetition, and a bot (Maia) reads the game's history.
let positionKeys: string[] = [];

// A Win-it that slipped to level (walkthrough F8): the move the win went at,
// with its evals for the opt-in slip log, and the dead-level moves since.
let winSlip: { slip: PlayoutSlip; refEval: PositionEval | null; postEval: PositionEval } | null = null;
let levelRun = 0;
function clearWinSlip() {
  winSlip = null;
  levelRun = 0;
}

function repetitions(fen: string): number {
  const key = positionKey(fen);
  let n = 0;
  for (const k of positionKeys) if (positionKey(k) === key) n += 1;
  return n;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Everything the opt-in "add to training queue" insert needs, captured at slip
// time — logSlip() runs after the play-out finished (or was even reset), so it
// must not read live store/option state.
interface SlipLogPayload {
  slip: PlayoutSlip;
  refEval: PositionEval;
  postEval: PositionEval | null;
  sourceGameId: string | null;
  userColor: 'white' | 'black';
  target: PlayoutTarget;
}

let pendingSlipLog: SlipLogPayload | null = null;

function stashSlipLog(slip: PlayoutSlip, refEval: PositionEval | null, postEval: PositionEval | null): SlipLogStatus {
  const opts = activeOpts;
  if (!opts || !slip.bestUci || !refEval) {
    pendingSlipLog = null;
    return 'unavailable';
  }
  pendingSlipLog = {
    slip,
    refEval,
    postEval,
    sourceGameId: opts.sourceGameId,
    userColor: opts.userColor,
    target: opts.target,
  };
  return 'idle';
}

async function insertSlipBlunder(payload: SlipLogPayload): Promise<void> {
  const { slip, refEval, postEval } = payload;
  await supabaseService.insertBlunders([
    {
      kind: 'endgame',
      game_id: payload.sourceGameId,
      fen: slip.fenBefore,
      move_number: fullmoveFromFen(slip.fenBefore),
      played_move: slip.playedUci,
      correct_moves: [{ move: refEval.bestMove, eval: refEval.scoreCp }],
      eval_before: refEval.scoreCp,
      eval_after: postEval?.scoreCp ?? 0,
      eval_swing:
        slip.chancesLost != null
          ? Math.round(slip.chancesLost)
          : roundedChancesLost(refEval.scoreCp, postEval?.scoreCp ?? 0),
      side_to_move: payload.userColor,
      phase: 'endgame',
      analysis_depth: refEval.depth,
      solution_line: {
        pv: refEval.principalVariation,
        playedPv: postEval?.principalVariation ?? [],
        v: 1,
      },
      motifs: [],
      drill_data: { deservedResult: payload.target, sourceGameId: payload.sourceGameId, v: 1 },
    },
  ]);
}

// The in-flight reference eval for the current user-to-move position. It runs
// in the background so the board is live immediately; processMove awaits it
// (usually already resolved) before judging.
interface PendingRef {
  token: number;
  fen: string;
  promise: Promise<PositionEval | null>;
}
let pendingRef: PendingRef | null = null;

export const useEndgamePlayoutStore = create<EndgamePlayoutState>((set, get) => {
  function finish(result: Omit<PlayoutResult, 'tookBack'>): void {
    set({
      phase: result.success ? 'passed' : 'failed',
      slip: result.slip,
      terminal: result.terminal,
    });
    activeOpts?.onFinish?.({ ...result, tookBack: get().tookBack });
  }

  async function warmupEngine() {
    const sf = await getOpponentStockfish();
    await sf.newGame();
    // The opponent singleton may be weakened by other users of setoption;
    // ucinewgame does NOT clear option state, so force full strength.
    await sf.setOptions({ UCI_LimitStrength: 'false' });
    return sf;
  }

  function kickRefEval(fen: string, token: number, warmup: boolean): Promise<PositionEval | null> {
    const promise: Promise<PositionEval | null> = (async () => {
      const sf = warmup ? await warmupEngine() : await getOpponentStockfish();
      return sf.evaluateSmart(fen, REF_EVAL_OPTS);
    })().then(
      (ev) => {
        if (activeToken === token && pendingRef?.promise === promise) {
          pendingRef = null;
          set({ refEval: ev, refPending: false });
        }
        return ev;
      },
      (err: unknown) => {
        if (activeToken === token && pendingRef?.promise === promise) {
          pendingRef = null;
          set({ refPending: false, engineError: errorMessage(err) });
        }
        return null;
      },
    );
    pendingRef = { token, fen, promise };
    return promise;
  }

  /**
   * Put `fen` on the board and enter `solving` right away. The reference eval
   * (needed only to judge the move, not to make it) runs in the background
   * unless a cached one is supplied.
   */
  function beginFrom(fen: string, token: number, restoredRef: PositionEval | null): void {
    if (!activeOpts) return;
    pendingSlipLog = null;
    pendingRef = null;
    set({
      phase: 'solving',
      fen,
      lastMove: null,
      slip: null,
      terminal: null,
      adjudication: null,
      engineError: null,
      slipLog: 'idle',
      refEval: restoredRef,
      refPending: restoredRef === null,
      premove: null,
    });
    if (restoredRef === null) {
      void kickRefEval(fen, token, true);
    } else {
      void warmupEngine().catch((err) => {
        if (activeToken === token) set({ engineError: errorMessage(err) });
      });
    }
  }

  /**
   * Play a queued premove once the user is to move again. A premove that the
   * engine's reply made illegal is dropped silently, like chessground does.
   */
  function playPremove(fen: string, token: number): void {
    const move = get().premove;
    if (!move) return;
    set({ premove: null });
    const played = { ...move, promotion: move.promotion ?? needsPromotion(fen, move) };
    try {
      new Chess(fen).move({ from: played.from, to: played.to, promotion: played.promotion });
    } catch {
      return;
    }
    // Let the reply render first, so the premove reads as a reply to it.
    setTimeout(() => {
      if (activeToken !== token || get().phase !== 'solving' || get().fen !== fen) return;
      void get().processMove(played);
    }, PREMOVE_DELAY_MS);
  }

  return {
    phase: 'idle',
    fen: '',
    startFen: '',
    userColor: 'white',
    target: 'win',
    rules: { mode: 'finish' },
    lastMove: null,
    heldStreak: 0,
    holdTarget: null,
    userMovesPlayed: 0,
    refEval: null,
    refPending: false,
    premove: null,
    slip: null,
    terminal: null,
    adjudication: null,
    engineError: null,
    slipLog: 'idle',
    history: [],
    allowTakeBack: false,
    tookBack: false,
    unplayable: null,

    start: async (opts) => {
      const token = ++nextToken;
      activeToken = token;
      activeOpts = opts;
      stopOpponentSearch();
      positionKeys = [opts.startFen];
      clearWinSlip();
      set({
        startFen: opts.startFen,
        userColor: opts.userColor,
        target: opts.target,
        rules: opts.rules,
        holdTarget: opts.rules.mode === 'hold' ? opts.rules.holdMoves : null,
        allowTakeBack: opts.allowTakeBack ?? false,
        tookBack: false,
        heldStreak: 0,
        userMovesPlayed: 0,
        history: [],
        unplayable: null,
      });
      // A start the user can't move from (opponent to move, game already
      // over, corrupt FEN) would leave a dead board: say so instead, and keep
      // the engine out of it.
      const problem = playoutStartProblem(opts.startFen, opts.userColor);
      if (problem) {
        pendingRef = null;
        pendingSlipLog = null;
        set({
          phase: 'unplayable',
          unplayable: problem,
          fen: problem === 'invalid-fen' ? '' : opts.startFen,
          lastMove: null,
          slip: null,
          terminal: null,
          adjudication: null,
          engineError: null,
          refEval: null,
          refPending: false,
          premove: null,
        });
        return;
      }
      beginFrom(opts.startFen, token, null);
    },

    processMove: async (move) => {
      const state = get();
      if (state.phase !== 'solving') return;
      const token = activeToken;
      const {
        fen: preFen,
        lastMove: preLastMove,
        userColor,
        target,
        rules,
        heldStreak,
        userMovesPlayed,
      } = state;

      const chess = new Chess(preFen);
      let result;
      try {
        result = chess.move({ from: move.from, to: move.to, promotion: move.promotion });
      } catch {
        // Illegal (stale drag/animation race) — snap back.
        set({ fen: preFen, lastMove: preLastMove });
        return;
      }
      const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
      const afterFen = chess.fen();
      const entry: PlayoutHistoryEntry = {
        fen: preFen,
        lastMove: preLastMove,
        refEval: state.refEval,
        heldStreak,
        userMovesPlayed,
        positionKeysLen: positionKeys.length,
      };
      const historyLen = state.history.length;
      positionKeys.push(afterFen);
      set({
        fen: afterFen,
        lastMove: [move.from, move.to],
        phase: 'judging',
        history: [...state.history, entry],
      });

      try {
        // The reference eval normally landed while the user was thinking; if
        // they moved first, wait for the remainder.
        let refEval = state.refEval;
        if (!refEval && pendingRef && pendingRef.token === token && pendingRef.fen === preFen) {
          // Never make the user wait for it: stop it where it is.
          stopOpponentSearch();
          refEval = await pendingRef.promise;
          if (activeToken !== token) return;
        }
        // Patch the snapshot so take-back restores a cached eval, not a wait.
        entry.refEval = refEval;

        // Terminal before any engine call — parseEvalCp's 0 is ambiguous there.
        const term = terminalState(afterFen, userColor, repetitions(afterFen));
        if (term) {
          const outcome = judgeTerminal(term, target);
          if (outcome === 'fail' && refEval) {
            // e.g. stalemating from a winning position — a real, loggable slip.
            const slip: PlayoutSlip = {
              fenBefore: preFen,
              moveNumber: fullmoveFromFen(preFen),
              playedUci: uci,
              playedSan: result.san,
              bestUci: refEval.bestMove,
              bestSan: uciToSan(preFen, refEval.bestMove),
              chancesLost: null,
              refutationPv: [],
              heldStreakAtSlip: heldStreak,
              userMovesPlayedAtSlip: userMovesPlayed,
              refEvalAtSlip: refEval,
              evalAfterSlip: null,
              historyLenAtSlip: historyLen,
            };
            set({ slipLog: stashSlipLog(slip, refEval, null) });
            finish({ success: false, slip, ending: 'terminal', terminal: term });
          } else {
            finish({ success: outcome === 'success', slip: null, ending: 'terminal', terminal: term });
          }
          return;
        }

        const sf = await getOpponentStockfish();
        const postEval = await sf.evaluateSmart(afterFen, JUDGE_EVAL_OPTS);
        if (activeToken !== token) return;

        // refEval position has the user to move; afterFen has the opponent.
        const userWinPctBefore = refEval
          ? winPercent(cpForColor(refEval.scoreCp, userColor, userColor))
          : winPercent(cpForColor(-postEval.scoreCp, userColor, userColor));
        const userWinPctAfter = winPercent(-postEval.scoreCp);
        const recommended = !!refEval?.bestMove && refEval.bestMove === uci;
        const judged = judgeUserMove({
          target,
          userWinPctBefore: refEval ? userWinPctBefore : null,
          userWinPctAfter,
          recommended,
          heldStreak,
          rules,
        });
        const slipRef = refEval;

        if (judged.verdict === 'fail') {
          const slip: PlayoutSlip = {
            fenBefore: preFen,
            moveNumber: fullmoveFromFen(preFen),
            playedUci: uci,
            playedSan: result.san,
            bestUci: slipRef?.bestMove ?? '',
            bestSan: slipRef ? uciToSan(preFen, slipRef.bestMove) : null,
            chancesLost: Math.max(0, userWinPctBefore - userWinPctAfter),
            refutationPv: postEval.principalVariation,
            heldStreakAtSlip: heldStreak,
            userMovesPlayedAtSlip: userMovesPlayed,
            refEvalAtSlip: slipRef,
            evalAfterSlip: postEval.scoreCp,
            historyLenAtSlip: historyLen,
          };
          set({ slipLog: stashSlipLog(slip, slipRef, postEval) });
          finish({ success: false, slip, ending: 'slip', terminal: null });
          return;
        }
        // A Win-it that slipped to dead level ends as a draw after a while,
        // naming the move the win went at (walkthrough F8).
        if (rules.mode === 'finish' && target === 'win' && !rules.failBelowPct) {
          if (userWinPctAfter >= WIN_HOLD_PCT) clearWinSlip();
          else {
            if (!winSlip && userWinPctBefore >= WIN_HOLD_PCT) {
              winSlip = {
                slip: {
                  fenBefore: preFen,
                  moveNumber: fullmoveFromFen(preFen),
                  playedUci: uci,
                  playedSan: result.san,
                  bestUci: slipRef?.bestMove ?? '',
                  bestSan: slipRef ? uciToSan(preFen, slipRef.bestMove) : null,
                  chancesLost: Math.max(0, userWinPctBefore - userWinPctAfter),
                  refutationPv: postEval.principalVariation,
                  heldStreakAtSlip: heldStreak,
                  userMovesPlayedAtSlip: userMovesPlayed,
                  refEvalAtSlip: slipRef,
                  evalAfterSlip: postEval.scoreCp,
                  historyLenAtSlip: historyLen,
                  drawnOut: true,
                },
                refEval: slipRef,
                postEval,
              };
            }
            if (winSlip) {
              levelRun = Math.abs(postEval.scoreCp) <= DEAD_LEVEL_CP ? levelRun + 1 : 0;
              if (levelRun >= DEAD_LEVEL_MOVES) {
                const { slip: drawn, refEval: drawnRef, postEval: drawnPost } = winSlip;
                clearWinSlip();
                set({ slipLog: stashSlipLog(drawn, drawnRef, drawnPost), userMovesPlayed: userMovesPlayed + 1 });
                finish({ success: false, slip: drawn, ending: 'slip', terminal: null });
                return;
              }
            }
          }
        }
        // A win on the Endgames tab is played to checkmate: no resignation.
        const adjudication: PlayoutAdjudication | null =
          judged.verdict === 'adjudicated-success'
            ? 'held'
            : resignationAllowed(rules, target) &&
                engineResigns({ scoreCp: postEval.scoreCp, depth: postEval.depth })
              ? 'resigned'
              : rules.mode === 'finish' &&
                  target === 'draw' &&
                  engineAcceptsDraw({
                    fen: afterFen,
                    scoreCp: postEval.scoreCp,
                    depth: postEval.depth,
                    acceptCp: rules.drawAcceptCp,
                  })
                ? 'drawAccepted'
                : null;
        if (adjudication) {
          set({ heldStreak: judged.heldStreak, userMovesPlayed: userMovesPlayed + 1, adjudication });
          finish({ success: true, slip: null, ending: 'adjudicated', terminal: null });
          return;
        }

        set({
          heldStreak: judged.heldStreak,
          userMovesPlayed: userMovesPlayed + 1,
          phase: 'thinking',
        });

        // The reply: the Play bot when one is set, else the engine's best.
        let replyUci = '';
        const opponent = activeOpts?.opponent;
        if (opponent) {
          try {
            replyUci = await opponent([...positionKeys], new Chess(afterFen));
          } catch (err) {
            console.warn('[endgame] bot move failed; the engine replies', err);
          }
          if (activeToken !== token) return;
        }
        if (!replyUci) {
          const reply = await sf.evaluateSmart(afterFen, REPLY_OPTS);
          if (activeToken !== token) return;
          replyUci = reply.bestMove;
        }
        if (!replyUci) {
          // Defensive: engine sees no move — re-check terminal.
          const t = terminalState(afterFen, userColor, repetitions(afterFen));
          if (t) finish({ success: judgeTerminal(t, target) === 'success', slip: null, ending: 'terminal', terminal: t });
          return;
        }
        const replyChess = new Chess(afterFen);
        try {
          replyChess.move({
            from: replyUci.slice(0, 2),
            to: replyUci.slice(2, 4),
            promotion: (replyUci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
          });
        } catch {
          set({ engineError: `Engine played an illegal move (${replyUci})`, phase: 'solving' });
          return;
        }
        const replyFen = replyChess.fen();
        const replyMove: [string, string] = [replyUci.slice(0, 2), replyUci.slice(2, 4)];
        positionKeys.push(replyFen);

        const replyTerm = terminalState(replyFen, userColor, repetitions(replyFen));
        if (replyTerm) {
          set({ fen: replyFen, lastMove: replyMove });
          finish({
            success: judgeTerminal(replyTerm, target) === 'success',
            slip: null,
            ending: 'terminal',
            terminal: replyTerm,
          });
          return;
        }

        // Show the reply now; the reference eval for the next user move (the
        // judge's "before" and the correct_moves source if they slip) runs in
        // the background while the user thinks.
        set({
          phase: 'solving',
          fen: replyFen,
          lastMove: replyMove,
          refEval: null,
          refPending: true,
        });
        void kickRefEval(replyFen, token, false);
        playPremove(replyFen, token);
      } catch (err) {
        if (activeToken !== token) return;
        positionKeys.length = entry.positionKeysLen;
        set({
          phase: 'solving',
          fen: preFen,
          lastMove: preLastMove,
          engineError: errorMessage(err),
          premove: null,
          history: get().history.filter((e) => e !== entry),
        });
      }
    },

    queuePremove: (move) => {
      const { phase } = get();
      if (phase !== 'judging' && phase !== 'thinking') return;
      set({ premove: move });
    },

    clearPremove: () => set({ premove: null }),

    retry: async (from) => {
      const opts = activeOpts;
      const state = get();
      // An unplayable start stays unplayable; there is nothing to retry.
      if (!opts || state.phase === 'unplayable') return;
      const slip = from === 'slip' ? state.slip : null;
      const token = ++nextToken;
      activeToken = token;
      stopOpponentSearch();
      if (slip) {
        // Retrying from the mistake keeps the hold progress earned before it
        // and the cached reference eval, so there's no wait.
        clearWinSlip();
        const slipEntry = state.history[slip.historyLenAtSlip];
        positionKeys.length = slipEntry?.positionKeysLen ?? positionKeys.length;
        set({
          heldStreak: slip.heldStreakAtSlip,
          userMovesPlayed: slip.userMovesPlayedAtSlip,
          history: state.history.slice(0, slip.historyLenAtSlip),
        });
        beginFrom(slip.fenBefore, token, slip.refEvalAtSlip);
        return;
      }
      // Restarting the play-out starts the count over.
      const startRef =
        state.history[0]?.fen === opts.startFen
          ? state.history[0].refEval
          : state.slip?.fenBefore === opts.startFen
            ? state.slip.refEvalAtSlip
            : null;
      positionKeys = [opts.startFen];
      clearWinSlip();
      set({ heldStreak: 0, userMovesPlayed: 0, history: [], tookBack: false });
      beginFrom(opts.startFen, token, startRef);
    },

    takeBack: () => {
      const state = get();
      if (!state.allowTakeBack || !canPlayOrPremove(state.phase) || state.history.length === 0) return;
      const entry = state.history[state.history.length - 1];
      // Abandon whatever runs for the position we're leaving (the background
      // eval, the judge, the reply search); the new token makes every pending
      // await of the old move bail out.
      stopOpponentSearch();
      const token = ++nextToken;
      activeToken = token;
      pendingRef = null;
      positionKeys.length = entry.positionKeysLen;
      clearWinSlip();
      set({
        phase: 'solving',
        tookBack: true,
        fen: entry.fen,
        lastMove: entry.lastMove,
        refEval: entry.refEval,
        refPending: entry.refEval === null,
        heldStreak: entry.heldStreak,
        userMovesPlayed: entry.userMovesPlayed,
        engineError: null,
        premove: null,
        history: state.history.slice(0, -1),
      });
      if (entry.refEval === null) void kickRefEval(entry.fen, token, false);
    },

    logSlip: async () => {
      const payload = pendingSlipLog;
      const status = get().slipLog;
      if (!payload || status === 'saving' || status === 'saved') return;
      set({ slipLog: 'saving' });
      try {
        await insertSlipBlunder(payload);
        // Only report success for the slip the user asked about — a new
        // play-out may have replaced it while the insert was in flight.
        if (pendingSlipLog === payload) set({ slipLog: 'saved' });
      } catch (err) {
        console.warn('[endgame] failed to log slip', err);
        if (pendingSlipLog === payload) set({ slipLog: 'error' });
      }
    },

    reset: () => {
      activeToken = ++nextToken;
      activeOpts = null;
      pendingSlipLog = null;
      pendingRef = null;
      positionKeys = [];
      clearWinSlip();
      stopOpponentSearch();
      set({
        phase: 'idle',
        fen: '',
        startFen: '',
        lastMove: null,
        heldStreak: 0,
        holdTarget: null,
        userMovesPlayed: 0,
        refEval: null,
        refPending: false,
        premove: null,
        slip: null,
        terminal: null,
        adjudication: null,
        engineError: null,
        slipLog: 'idle',
        history: [],
        allowTakeBack: false,
        tookBack: false,
        unplayable: null,
      });
    },
  };
});
