import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PositionEval, SmartEvalOptions } from '../stockfish/stockfishWorkerClient';
import { FINISH_RULES, HOLD_RULES } from '../chess/adjudication';

const insertBlunders = vi.fn(async (_rows: Array<Record<string, unknown>>) => {});
vi.mock('../services/supabaseService', () => ({
  supabaseService: {
    get insertBlunders() {
      return insertBlunders;
    },
  },
}));

// Scripted engine. Reference / judge evals (the depth-50 time-capped
// budgets) come from evalQueue in FIFO order; replies (shallower cap) from replyQueue.
// Either queue may hold a promise so a test can hold an eval in flight.
const evalQueue: Array<PositionEval | Promise<PositionEval>> = [];
const replyQueue: string[] = [];
const stopOpponentSearch = vi.fn();
vi.mock('../hooks/useStockfish', () => ({
  getOpponentStockfish: async () => ({
    newGame: async () => {},
    setOptions: async () => {},
    evaluateSmart: async (_fen: string, opts: SmartEvalOptions): Promise<PositionEval> => {
      if (opts.maxDepth !== 50) {
        const next = replyQueue.shift();
        if (next == null) throw new Error('reply queue empty');
        return { scoreCp: 0, bestMove: next, principalVariation: [next], depth: 20 };
      }
      const next = evalQueue.shift();
      if (!next) throw new Error('eval queue empty');
      return await next;
    },
  }),
  get stopOpponentSearch() {
    return stopOpponentSearch;
  },
}));

import { useEndgamePlayoutStore } from './endgamePlayoutStore';

const getState = () => useEndgamePlayoutStore.getState();

// Bare kings + white pawn: plenty of quiet legal moves, no accidental terminals.
const START_FEN = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 40';
// Same, 15 quiet plies already on the clock — one more quiet move reaches the
// draw-acceptance spell.
const QUIET_FEN = '4k3/8/8/8/8/8/4P3/4K3 w - - 15 40';
// White queen vs bare king, nothing attacked: a long, non-terminal win.
const QUEEN_FEN = 'k7/8/8/8/8/8/8/K5Q1 w - - 0 1';

function ev(scoreCp: number, bestMove = 'e2e4', pv: string[] = ['e2e4', 'e8d8']): PositionEval {
  return { scoreCp, bestMove, principalVariation: pv, depth: 20 };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Wait for the background reference eval of the current position to land. */
async function awaitRef() {
  await vi.waitFor(() => expect(getState().refPending).toBe(false));
}

async function startPlayout(
  overrides: Partial<Parameters<ReturnType<typeof getState>['start']>[0]> = {},
) {
  evalQueue.push(ev(0)); // reference eval of the start position
  await getState().start({
    startFen: START_FEN,
    userColor: 'white',
    target: 'draw',
    sourceGameId: 'game-1',
    rules: HOLD_RULES,
    ...overrides,
  });
  await awaitRef();
}

/** One holding move: postEval equal, engine replies, next reference eval equal. */
async function playHoldingMove(from: string, to: string, reply: string, score = 0) {
  evalQueue.push(ev(score)); // postEval — result held
  replyQueue.push(reply);
  evalQueue.push(ev(-score)); // next reference eval (user to move)
  await getState().processMove({ from, to });
  await awaitRef();
}

/** One losing move: postEval says the opponent is winning. */
async function playLosingMove(from: string, to: string) {
  // +500 for the side to move (the opponent): a negative score for the user.
  evalQueue.push(ev(500, 'e8d8', ['e8d8', 'e1f1', 'd8c7']));
  await getState().processMove({ from, to });
}

beforeEach(() => {
  getState().reset();
  evalQueue.length = 0;
  replyQueue.length = 0;
  insertBlunders.mockClear();
  stopOpponentSearch.mockClear();
});

describe('endgamePlayoutStore judging', () => {
  async function startWin(refBest: string) {
    evalQueue.push(ev(1000, refBest)); // ref: +10, hint = refBest
    await getState().start({
      startFen: START_FEN,
      userColor: 'white',
      target: 'win',
      sourceGameId: 'game-1',
      rules: FINISH_RULES,
    });
    await awaitRef();
  }

  it('keeps going on a big drop that stays positive: no second look', async () => {
    await startWin('e1d1');
    evalQueue.push(ev(-30)); // judge: user +0.3, down from +10
    replyQueue.push('e8d8');
    evalQueue.push(ev(30)); // next ref
    await getState().processMove({ from: 'e1', to: 'f2' });
    await awaitRef();
    expect(getState().phase).toBe('solving');
    expect(evalQueue).toHaveLength(0);
  });

  it('fails the first negative score at once, with the hinted move as best', async () => {
    await startWin('e1d1');
    evalQueue.push(ev(40, 'e8d7', ['e8d7'])); // judge: user −0.4
    await getState().processMove({ from: 'e1', to: 'f2' });
    const state = getState();
    expect(state.phase).toBe('failed');
    expect(state.slip?.bestUci).toBe('e1d1');
    expect(state.slip?.refutationPv).toEqual(['e8d7']);
    expect(state.slip?.evalAfterSlip).toBe(40);
  });

  it('never fails the hinted move', async () => {
    await startWin('e1d1');
    evalQueue.push(ev(300)); // judge disagrees: user −3
    replyQueue.push('e8d8');
    evalQueue.push(ev(-300));
    await getState().processMove({ from: 'e1', to: 'd1' });
    await awaitRef();
    expect(getState().phase).toBe('solving');
  });

  it('a win goal on the Endgames tab plays on to checkmate: the bot never resigns', async () => {
    const results: boolean[] = [];
    evalQueue.push(ev(900, 'g1g7'));
    await getState().start({
      startFen: QUEEN_FEN,
      userColor: 'white',
      target: 'win',
      sourceGameId: null,
      rules: FINISH_RULES,
      onFinish: (r) => results.push(r.success),
    });
    await awaitRef();
    evalQueue.push(ev(-9990)); // judge: the bot is getting mated, at depth 20
    replyQueue.push('a8b8');
    evalQueue.push(ev(9990)); // next ref
    await getState().processMove({ from: 'g1', to: 'g7' });
    await awaitRef();
    expect(getState().phase).toBe('solving');
    expect(getState().adjudication).toBeNull();
    expect(results).toEqual([]);
  });

  it('a draw goal still passes when the bot resigns', async () => {
    const results: boolean[] = [];
    evalQueue.push(ev(900, 'g1g7'));
    await getState().start({
      startFen: QUEEN_FEN,
      userColor: 'white',
      target: 'draw',
      sourceGameId: null,
      rules: FINISH_RULES,
      onFinish: (r) => results.push(r.success),
    });
    await awaitRef();
    evalQueue.push(ev(-1200)); // judge: user +12 at depth 20
    await getState().processMove({ from: 'g1', to: 'g7' });
    expect(getState().phase).toBe('passed');
    expect(getState().adjudication).toBe('resigned');
    expect(results).toEqual([true]);
  });

  it('a hold-mode queue drill still passes when the engine resigns', async () => {
    evalQueue.push(ev(900, 'g1g7'));
    await getState().start({
      startFen: QUEEN_FEN,
      userColor: 'white',
      target: 'win',
      sourceGameId: null,
      rules: HOLD_RULES,
    });
    await awaitRef();
    evalQueue.push(ev(-1200));
    await getState().processMove({ from: 'g1', to: 'g7' });
    expect(getState().phase).toBe('passed');
    expect(getState().adjudication).toBe('resigned');
  });

  it('stops a still-running reference eval when the user moves first', async () => {
    const ref = deferred<PositionEval>();
    evalQueue.push(ref.promise);
    await getState().start({
      startFen: START_FEN,
      userColor: 'white',
      target: 'draw',
      sourceGameId: null,
      rules: HOLD_RULES,
    });
    evalQueue.push(ev(0));
    replyQueue.push('e8d8');
    evalQueue.push(ev(0));
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    expect(stopOpponentSearch).toHaveBeenCalled();
    ref.resolve(ev(0, 'e1f1'));
    await moving;
    await awaitRef();
    expect(getState().phase).toBe('solving');
  });
});

describe('endgamePlayoutStore premoves', () => {
  it('queues a move while the engine thinks and plays it after the reply', async () => {
    await startPlayout({ rules: FINISH_RULES });
    const post = deferred<PositionEval>();
    evalQueue.push(post.promise); // judge of e1d1
    replyQueue.push('e8d8');
    evalQueue.push(ev(0)); // ref after the reply
    evalQueue.push(ev(0)); // judge of the premove d1c1
    replyQueue.push('d8e8');
    evalQueue.push(ev(0)); // ref after the second reply
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    getState().queuePremove({ from: 'd1', to: 'c1' });
    expect(getState().premove).toEqual({ from: 'd1', to: 'c1' });
    post.resolve(ev(0));
    await moving;
    await vi.waitFor(() => expect(getState().userMovesPlayed).toBe(2));
    await awaitRef();
    expect(getState().premove).toBeNull();
    expect(getState().lastMove).toEqual(['d8', 'e8']);
  });

  it('drops a premove the reply made illegal', async () => {
    await startPlayout({ rules: FINISH_RULES });
    const post = deferred<PositionEval>();
    evalQueue.push(post.promise);
    replyQueue.push('e8d8');
    evalQueue.push(ev(0));
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    getState().queuePremove({ from: 'd1', to: 'd5' }); // a king can't go there
    post.resolve(ev(0));
    await moving;
    await awaitRef();
    await new Promise((r) => setTimeout(r, 200));
    expect(getState().premove).toBeNull();
    expect(getState().userMovesPlayed).toBe(1);
    expect(getState().phase).toBe('solving');
  });

  it('ignores a premove while it is already your move', async () => {
    await startPlayout({ rules: FINISH_RULES });
    getState().queuePremove({ from: 'e1', to: 'd1' });
    expect(getState().premove).toBeNull();
  });
});

describe('endgamePlayoutStore slips', () => {
  it('captures hold progress on the slip and restores it on retry("slip") without a new eval', async () => {
    await startPlayout();
    await playHoldingMove('e1', 'd1', 'e8d8');
    expect(getState().heldStreak).toBe(1);

    await playLosingMove('d1', 'c1');
    const state = getState();
    expect(state.phase).toBe('failed');
    expect(state.slip?.heldStreakAtSlip).toBe(1);
    expect(state.slip?.userMovesPlayedAtSlip).toBe(1);
    expect(state.slip?.refutationPv).toEqual(['e8d8', 'e1f1', 'd8c7']);

    await getState().retry('slip');
    expect(getState().phase).toBe('solving');
    expect(getState().heldStreak).toBe(1);
    expect(getState().userMovesPlayed).toBe(1);
    expect(getState().refPending).toBe(false);
    expect(getState().refEval).not.toBeNull();
    expect(evalQueue).toHaveLength(0);
  });

  it('resets hold progress on retry("start") and reuses the start eval', async () => {
    await startPlayout();
    await playHoldingMove('e1', 'd1', 'e8d8');
    await playLosingMove('d1', 'c1');

    await getState().retry('start');
    expect(getState().heldStreak).toBe(0);
    expect(getState().userMovesPlayed).toBe(0);
    expect(getState().fen).toBe(START_FEN);
    expect(getState().refPending).toBe(false);
    expect(getState().history).toEqual([]);
  });

  it('does not log slips automatically; logSlip() inserts on demand', async () => {
    await startPlayout();
    await playLosingMove('e1', 'd1');
    expect(getState().phase).toBe('failed');
    expect(insertBlunders).not.toHaveBeenCalled();
    expect(getState().slipLog).toBe('idle');

    await getState().logSlip();
    expect(insertBlunders).toHaveBeenCalledTimes(1);
    const row = insertBlunders.mock.calls[0]![0][0]!;
    expect(row.kind).toBe('endgame');
    expect(row.game_id).toBe('game-1');
    expect(row.fen).toBe(START_FEN);
    expect(getState().slipLog).toBe('saved');

    // Pressing again is a no-op once saved.
    await getState().logSlip();
    expect(insertBlunders).toHaveBeenCalledTimes(1);
  });

  it('marks the log as errored when the insert fails', async () => {
    await startPlayout();
    await playLosingMove('e1', 'd1');
    insertBlunders.mockRejectedValueOnce(new Error('offline'));
    await getState().logSlip();
    expect(getState().slipLog).toBe('error');

    // Retrying the save can still succeed.
    await getState().logSlip();
    expect(getState().slipLog).toBe('saved');
  });
});

describe('endgamePlayoutStore setup and background evals', () => {
  it('is playable immediately while the reference eval is still running', async () => {
    const ref = deferred<PositionEval>();
    evalQueue.push(ref.promise);
    await getState().start({
      startFen: START_FEN,
      userColor: 'white',
      target: 'draw',
      sourceGameId: null,
      rules: HOLD_RULES,
    });
    expect(getState().phase).toBe('solving');
    expect(getState().fen).toBe(START_FEN);
    expect(getState().refEval).toBeNull();
    expect(getState().refPending).toBe(true);

    ref.resolve(ev(0));
    await awaitRef();
    expect(getState().refEval?.scoreCp).toBe(0);
  });

  it('judges a move played before the reference eval landed, and patches history', async () => {
    const ref = deferred<PositionEval>();
    evalQueue.push(ref.promise);
    await getState().start({
      startFen: START_FEN,
      userColor: 'white',
      target: 'draw',
      sourceGameId: null,
      rules: HOLD_RULES,
    });
    evalQueue.push(ev(0)); // postEval
    replyQueue.push('e8d8');
    evalQueue.push(ev(0)); // next reference eval
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    expect(getState().phase).toBe('judging');
    ref.resolve(ev(0, 'e1f1'));
    await moving;
    await awaitRef();
    expect(getState().phase).toBe('solving');
    expect(getState().heldStreak).toBe(1);
    expect(getState().history[0]?.refEval?.bestMove).toBe('e1f1');
  });

  it('commits the engine reply before the next reference eval lands', async () => {
    await startPlayout();
    const nextRef = deferred<PositionEval>();
    evalQueue.push(ev(0));
    replyQueue.push('e8d8');
    evalQueue.push(nextRef.promise);
    await getState().processMove({ from: 'e1', to: 'd1' });
    expect(getState().phase).toBe('solving');
    expect(getState().lastMove).toEqual(['e8', 'd8']);
    expect(getState().fen.split(' ')[1]).toBe('w');
    expect(getState().refPending).toBe(true);
    nextRef.resolve(ev(0));
    await awaitRef();
    expect(getState().refEval).not.toBeNull();
  });

  // The owner's dead board: Kb1 in check from Ra1, White (the user) to move.
  const IN_CHECK = 'r4n1R/5k2/2R1p3/3pPp2/3P1P2/1P4P1/8/rK6 w - - 0 40';

  it('starts a live play-out with the user in check, and takes the escape', async () => {
    evalQueue.push(ev(-150, 'b1b2'));
    await getState().start({
      startFen: IN_CHECK,
      userColor: 'white',
      target: 'draw',
      sourceGameId: null,
      rules: FINISH_RULES,
    });
    expect(getState().phase).toBe('solving');
    expect(getState().unplayable).toBeNull();
    await awaitRef();
    evalQueue.push(ev(150)); // postEval (opponent to move): still holdable
    replyQueue.push('a1a2');
    evalQueue.push(ev(-150)); // next reference eval
    await getState().processMove({ from: 'b1', to: 'b2' });
    await awaitRef();
    expect(getState().phase).toBe('solving');
    expect(getState().userMovesPlayed).toBe(1);
  });

  it.each([
    ['wrong-side', IN_CHECK.replace(' w ', ' b ')],
    // Black is checkmated (back-rank): no legal move for the user.
    ['game-over', '4R1k1/5ppp/8/8/8/8/8/K7 b - - 0 1'],
    ['invalid-fen', 'not a fen'],
  ])('refuses a %s start without touching the engine', async (problem, fen) => {
    const userColor = problem === 'game-over' ? 'black' : 'white';
    await getState().start({ startFen: fen, userColor, target: 'draw', sourceGameId: null, rules: FINISH_RULES });
    expect(getState().phase).toBe('unplayable');
    expect(getState().unplayable).toBe(problem);
    expect(getState().refPending).toBe(false);
    expect(evalQueue).toHaveLength(0);
    // Nothing to retry, and a move is ignored.
    await getState().retry('start');
    await getState().processMove({ from: 'e1', to: 'e2' });
    expect(getState().phase).toBe('unplayable');
    // Reset leaves it.
    getState().reset();
    expect(getState().phase).toBe('idle');
    expect(getState().unplayable).toBeNull();
  });
});

describe('endgamePlayoutStore take-back', () => {
  it('is a no-op unless allowed, and with no history', async () => {
    await startPlayout();
    getState().takeBack();
    expect(getState().fen).toBe(START_FEN);
    await playHoldingMove('e1', 'd1', 'e8d8');
    const fenAfter = getState().fen;
    getState().takeBack();
    expect(getState().fen).toBe(fenAfter);
  });

  it('rewinds the move pair and restores the cached eval, ignoring a late background eval', async () => {
    await startPlayout({ rules: FINISH_RULES, allowTakeBack: true });
    const startRef = getState().refEval;
    const nextRef = deferred<PositionEval>();
    evalQueue.push(ev(0));
    replyQueue.push('e8d8');
    evalQueue.push(nextRef.promise);
    await getState().processMove({ from: 'e1', to: 'd1' });
    expect(getState().history).toHaveLength(1);
    expect(getState().userMovesPlayed).toBe(1);

    getState().takeBack();
    expect(stopOpponentSearch).toHaveBeenCalled();
    expect(getState().fen).toBe(START_FEN);
    expect(getState().lastMove).toBeNull();
    expect(getState().history).toEqual([]);
    expect(getState().heldStreak).toBe(0);
    expect(getState().userMovesPlayed).toBe(0);
    expect(getState().refEval).toBe(startRef);
    expect(getState().refPending).toBe(false);

    nextRef.resolve(ev(777));
    await Promise.resolve();
    await Promise.resolve();
    expect(getState().refEval).toBe(startRef);
  });

  it('works while the move is being judged: the late judge result is ignored', async () => {
    await startPlayout({ rules: FINISH_RULES, allowTakeBack: true });
    const startRef = getState().refEval;
    const post = deferred<PositionEval>();
    evalQueue.push(post.promise);
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    expect(getState().phase).toBe('judging');
    getState().takeBack();
    expect(stopOpponentSearch).toHaveBeenCalled();
    expect(getState().phase).toBe('solving');
    expect(getState().fen).toBe(START_FEN);
    expect(getState().history).toEqual([]);
    expect(getState().refEval).toBe(startRef);
    expect(getState().tookBack).toBe(true);
    // The judge lands late (a slip, even): nothing changes.
    post.resolve(ev(500));
    await moving;
    expect(getState().phase).toBe('solving');
    expect(getState().fen).toBe(START_FEN);
    expect(getState().slip).toBeNull();
  });

  it('works while the bot thinks: its late reply is ignored and the next move plays on', async () => {
    const reply = deferred<string>();
    const opponent = vi.fn(() => reply.promise);
    await startPlayout({ rules: FINISH_RULES, allowTakeBack: true, opponent });
    evalQueue.push(ev(0)); // judge
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    await vi.waitFor(() => expect(getState().phase).toBe('thinking'));
    getState().takeBack();
    expect(getState().phase).toBe('solving');
    expect(getState().fen).toBe(START_FEN);
    reply.resolve('e8d8');
    await moving;
    expect(getState().fen).toBe(START_FEN);
    expect(getState().lastMove).toBeNull();

    // The play-out goes on from the restored position.
    evalQueue.push(ev(0)); // judge
    opponent.mockImplementationOnce(async () => 'e8f8');
    evalQueue.push(ev(0)); // next ref
    await getState().processMove({ from: 'e1', to: 'f1' });
    await awaitRef();
    expect(getState().lastMove).toEqual(['e8', 'f8']);
    expect(getState().history).toHaveLength(1);
  });

  it('marks the finished play-out as taken back; a restart clears it', async () => {
    const results: Array<{ success: boolean; tookBack: boolean }> = [];
    await startPlayout({
      startFen: QUIET_FEN,
      rules: FINISH_RULES,
      allowTakeBack: true,
      onFinish: (r) => results.push({ success: r.success, tookBack: r.tookBack }),
    });
    const post = deferred<PositionEval>();
    evalQueue.push(post.promise);
    const moving = getState().processMove({ from: 'e1', to: 'd1' });
    getState().takeBack();
    post.resolve(ev(0));
    await moving;
    evalQueue.push(ev(0)); // level after the quiet spell: the bot accepts the draw
    await getState().processMove({ from: 'e1', to: 'd1' });
    expect(results).toEqual([{ success: true, tookBack: true }]);

    await getState().retry('start');
    expect(getState().tookBack).toBe(false);
  });

  it('does nothing once the play-out is over', async () => {
    await startPlayout({ startFen: QUIET_FEN, rules: FINISH_RULES, allowTakeBack: true });
    evalQueue.push(ev(0));
    await getState().processMove({ from: 'e1', to: 'd1' });
    expect(getState().phase).toBe('passed');
    getState().takeBack();
    expect(getState().phase).toBe('passed');
    expect(getState().tookBack).toBe(false);
  });
});

describe('endgamePlayoutStore bot opponent', () => {
  it('asks the bot for the reply with every FEN so far, and the engine only judges', async () => {
    const opponent = vi.fn(async (_fens: readonly string[]) => 'e8d8');
    await startPlayout({ rules: FINISH_RULES, opponent });
    evalQueue.push(ev(0)); // judge
    evalQueue.push(ev(0)); // next ref
    await getState().processMove({ from: 'e1', to: 'd1' });
    await awaitRef();
    expect(opponent).toHaveBeenCalledTimes(1);
    const fens = opponent.mock.calls[0][0];
    expect(fens[0]).toBe(START_FEN);
    expect(fens).toHaveLength(2);
    expect(fens[1].split(' ')[1]).toBe('b');
    expect(getState().lastMove).toEqual(['e8', 'd8']);
    expect(replyQueue).toHaveLength(0);
  });

  it('falls back to the engine reply when the bot fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await startPlayout({ rules: FINISH_RULES, opponent: async () => Promise.reject(new Error('no net')) });
    evalQueue.push(ev(0));
    replyQueue.push('e8f8');
    evalQueue.push(ev(0));
    await getState().processMove({ from: 'e1', to: 'd1' });
    await awaitRef();
    expect(getState().lastMove).toEqual(['e8', 'f8']);
    expect(getState().phase).toBe('solving');
    warn.mockRestore();
  });
});

describe('endgamePlayoutStore finish mode', () => {
  it('draw target: the engine accepts the draw after the quiet spell', async () => {
    const results: Array<{ success: boolean; ending: string }> = [];
    await startPlayout({
      startFen: QUIET_FEN,
      rules: FINISH_RULES,
      onFinish: (r) => results.push({ success: r.success, ending: r.ending }),
    });
    evalQueue.push(ev(0)); // postEval — level at depth 20, clock now 16
    await getState().processMove({ from: 'e1', to: 'd1' });
    expect(getState().phase).toBe('passed');
    expect(results).toEqual([{ success: true, ending: 'adjudicated' }]);
    expect(replyQueue).toHaveLength(0);
  });

  it('draw target: keeps playing while the quiet spell is short', async () => {
    await startPlayout({ rules: FINISH_RULES });
    await playHoldingMove('e1', 'd1', 'e8d8');
    expect(getState().phase).toBe('solving');
    expect(getState().holdTarget).toBeNull();
  });

  it('win target: never adjudicates on a hold, unlike hold mode', async () => {
    const walk: Array<[string, string, string]> = [
      ['g1', 'g2', 'a8b8'],
      ['g2', 'g3', 'b8a8'],
      ['g3', 'g4', 'a8b8'],
      ['g4', 'g5', 'b8a8'],
    ];
    await startPlayout({ startFen: QUEEN_FEN, target: 'win', rules: FINISH_RULES });
    for (const [from, to, reply] of walk) await playHoldingMove(from, to, reply, -900);
    expect(getState().phase).toBe('solving');
    expect(getState().heldStreak).toBe(4);

    getState().reset();
    await startPlayout({ startFen: QUEEN_FEN, target: 'win', rules: { mode: 'hold', holdMoves: 3 } });
    for (const [from, to, reply] of walk.slice(0, 2)) await playHoldingMove(from, to, reply, -900);
    evalQueue.push(ev(-900));
    await getState().processMove({ from: 'g3', to: 'g4' });
    expect(getState().phase).toBe('passed');
  });

  it('win target: a threefold repetition is a draw by rule, which fails the win', async () => {
    const results: Array<{ success: boolean; terminal: string | null }> = [];
    await startPlayout({
      startFen: QUEEN_FEN,
      target: 'win',
      rules: FINISH_RULES,
      onFinish: (r) => results.push({ success: r.success, terminal: r.terminal }),
    });
    const shuffle: Array<[string, string, string]> = [
      ['g1', 'g2', 'a8b8'],
      ['g2', 'g1', 'b8a8'], // start position, 2nd time
      ['g1', 'g2', 'a8b8'],
    ];
    for (const [from, to, reply] of shuffle) await playHoldingMove(from, to, reply, -900);
    expect(getState().phase).toBe('solving');
    evalQueue.push(ev(-900));
    replyQueue.push('b8a8'); // start position, 3rd time
    await getState().processMove({ from: 'g2', to: 'g1' });
    expect(getState().phase).toBe('failed');
    expect(results).toEqual([{ success: false, terminal: 'draw-rule' }]);
  });
});

describe('a Win-it that slips to dead level (walkthrough F8)', () => {
  const WHITE = ['e1d1', 'd1c1', 'c1b1', 'b1a1', 'a1a2', 'a2b2', 'b2c2', 'c2d2'];
  const BLACK = ['e8d8', 'd8c8', 'c8b8', 'b8a8', 'a8a7', 'a7b7', 'b7c7', 'c7d7'];

  async function startWin() {
    evalQueue.push(ev(1000, 'e1f1')); // +10 for the user to move
    await getState().start({ startFen: START_FEN, userColor: 'white', target: 'win', sourceGameId: 'game-1', rules: FINISH_RULES });
    await awaitRef();
  }

  /** One user move whose judge score is `after` (opponent to move), then a reply and a ref of `-after`. */
  async function play(i: number, after: number) {
    const m = WHITE[i];
    evalQueue.push(ev(after, BLACK[i], [BLACK[i]]));
    replyQueue.push(BLACK[i]);
    evalQueue.push(ev(-after, WHITE[i + 1] ?? 'e2e3'));
    await getState().processMove({ from: m.slice(0, 2), to: m.slice(2, 4) });
    await vi.waitFor(() => expect(['solving', 'failed']).toContain(getState().phase));
    if (getState().phase === 'solving') await awaitRef();
  }

  it('ends as a draw after 8 dead-level moves, naming the move the win went at', async () => {
    await startWin();
    for (let i = 0; i < 7; i++) {
      await play(i, 0);
      expect(getState().phase).toBe('solving');
    }
    await play(7, 0);
    expect(getState().phase).toBe('failed');
    expect(getState().slip).toMatchObject({ drawnOut: true, playedUci: 'e1d1', moveNumber: 40, bestUci: 'e1f1' });
  });

  it('keeps going while it is still winning, and a win back clears the count', async () => {
    await startWin();
    for (let i = 0; i < 4; i++) await play(i, 0); // slipped, level
    await play(4, -900); // the opponent errs: winning again (user +9)
    for (let i = 5; i < 8; i++) await play(i, 0); // level again: only 3 moves since
    expect(getState().phase).toBe('solving');
  });
});
