import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  DRAW_ACCEPT_CP,
  DRAW_ACCEPT_MIN_DEPTH,
  DRAW_ACCEPT_QUIET_PLIES,
  engineAcceptsDraw,
  engineResigns,
  FINISH_RULES,
  HOLD_MOVES,
  HOLD_RULES,
  judgeTerminal,
  judgeUserMove,
  playoutStartProblem,
  resignationAllowed,
  RESIGN_CP,
  RESIGN_MIN_DEPTH,
  terminalState,
  trivialDrawMaterial,
} from './adjudication';

describe('terminalState', () => {
  it('detects checkmate by the user (opponent to move, mated)', () => {
    // Back-rank mate: black king mated by white — black to move.
    const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
    const chess = new Chess(fen);
    chess.move({ from: 'a1', to: 'a8' });
    expect(terminalState(chess.fen(), 'white')).toBe('checkmate-by-user');
    expect(terminalState(chess.fen(), 'black')).toBe('checkmate-by-opponent');
  });

  it('detects stalemate', () => {
    // Classic stalemate: black king cornered, not in check, no moves.
    const fen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    expect(terminalState(fen, 'white')).toBe('stalemate');
  });

  it('detects insufficient material as a draw rule', () => {
    expect(terminalState('8/8/4k3/8/8/4K3/8/8 w - - 0 1', 'white')).toBe('draw-rule');
  });

  it('returns null for a live position', () => {
    expect(terminalState('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'white')).toBeNull();
  });

  it('treats a third occurrence as a draw by repetition', () => {
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    expect(terminalState(fen, 'white', 2)).toBeNull();
    expect(terminalState(fen, 'white', 3)).toBe('draw-rule');
  });
});

describe('judgeTerminal', () => {
  it('user checkmate succeeds on both targets', () => {
    expect(judgeTerminal('checkmate-by-user', 'win')).toBe('success');
    expect(judgeTerminal('checkmate-by-user', 'draw')).toBe('success');
  });
  it('opponent checkmate fails on both targets', () => {
    expect(judgeTerminal('checkmate-by-opponent', 'win')).toBe('fail');
    expect(judgeTerminal('checkmate-by-opponent', 'draw')).toBe('fail');
  });
  it('stalemate/draw succeed only on a draw target', () => {
    expect(judgeTerminal('stalemate', 'win')).toBe('fail');
    expect(judgeTerminal('stalemate', 'draw')).toBe('success');
    expect(judgeTerminal('draw-rule', 'win')).toBe('fail');
    expect(judgeTerminal('draw-rule', 'draw')).toBe('success');
  });
});

const hold = { rules: HOLD_RULES };

describe('judgeUserMove', () => {
  const base = { recommended: false, heldStreak: 0, rules: FINISH_RULES } as const;

  it('fails any negative score, for both targets', () => {
    expect(judgeUserMove({ ...base, target: 'win', userWinPctAfter: 49.9 }).verdict).toBe('fail');
    expect(judgeUserMove({ ...base, target: 'draw', userWinPctAfter: 49.9 }).verdict).toBe('fail');
  });

  it('lets a level or better score through, for both targets', () => {
    expect(judgeUserMove({ ...base, target: 'win', userWinPctAfter: 50 }).verdict).toBe('ok');
    expect(judgeUserMove({ ...base, target: 'draw', userWinPctAfter: 50 }).verdict).toBe('ok');
  });

  it('a start already below 0 fails only on a clear drop', () => {
    expect(judgeUserMove({ ...base, target: 'draw', userWinPctBefore: 40, userWinPctAfter: 37 }).verdict).toBe('ok');
    expect(judgeUserMove({ ...base, target: 'draw', userWinPctBefore: 40, userWinPctAfter: 34 }).verdict).toBe('fail');
    expect(judgeUserMove({ ...base, target: 'draw', userWinPctBefore: 60, userWinPctAfter: 49 }).verdict).toBe('fail');
  });

  it('never fails the recommended move', () => {
    expect(judgeUserMove({ ...base, target: 'win', userWinPctAfter: 20, recommended: true }).verdict).toBe('ok');
  });

  it('win target: extends the streak only while clearly winning', () => {
    expect(judgeUserMove({ ...base, target: 'win', userWinPctAfter: 80, heldStreak: 2 }).heldStreak).toBe(3);
    expect(judgeUserMove({ ...base, target: 'win', userWinPctAfter: 60, heldStreak: 2 })).toEqual({
      verdict: 'ok',
      heldStreak: 0,
    });
  });

  it('draw target: any non-negative move extends the streak', () => {
    expect(judgeUserMove({ ...base, target: 'draw', userWinPctAfter: 52, heldStreak: 4 }).heldStreak).toBe(5);
  });

  it('adjudicates success after HOLD_MOVES held moves in hold mode', () => {
    const r = judgeUserMove({
      ...base,
      rules: HOLD_RULES,
      target: 'draw',
      userWinPctAfter: 55,
      heldStreak: HOLD_MOVES - 1,
    });
    expect(r).toEqual({ verdict: 'adjudicated-success', heldStreak: HOLD_MOVES });
  });

  it('respects a custom hold length', () => {
    const rules = { mode: 'hold', holdMoves: 3 } as const;
    expect(judgeUserMove({ ...base, rules, target: 'win', userWinPctAfter: 90, heldStreak: 2 }).verdict).toBe(
      'adjudicated-success',
    );
  });

  it('never adjudicates success in finish mode', () => {
    const r = judgeUserMove({ ...base, target: 'draw', userWinPctAfter: 60, heldStreak: 100 });
    expect(r.verdict).toBe('ok');
  });
});

describe('engineResigns', () => {
  it('resigns at RESIGN_CP down at real depth', () => {
    expect(engineResigns({ scoreCp: -RESIGN_CP, depth: RESIGN_MIN_DEPTH })).toBe(true);
    expect(engineResigns({ scoreCp: -RESIGN_CP, depth: RESIGN_MIN_DEPTH - 1 })).toBe(false);
    expect(engineResigns({ scoreCp: -(RESIGN_CP - 1), depth: 30 })).toBe(false);
  });
  it('always resigns when it is getting mated', () => {
    expect(engineResigns({ scoreCp: -9995, depth: 4 })).toBe(true);
  });
  it('never resigns when the user is the one in trouble', () => {
    expect(engineResigns({ scoreCp: 9995, depth: 30 })).toBe(false);
  });
});

describe('resignationAllowed', () => {
  it('never lets the bot resign a win on the Endgames tab: play to checkmate', () => {
    expect(resignationAllowed(FINISH_RULES, 'win')).toBe(false);
  });
  it('keeps resignation for draw targets and for hold-mode queue drills', () => {
    expect(resignationAllowed(FINISH_RULES, 'draw')).toBe(true);
    expect(resignationAllowed(HOLD_RULES, 'win')).toBe(true);
    expect(resignationAllowed(HOLD_RULES, 'draw')).toBe(true);
  });
});

describe('trivialDrawMaterial', () => {
  it('accepts pawnless symmetric single pieces and bishop vs knight', () => {
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/R3K2r w - - 0 1')).toBe(true);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/Q3K2q w - - 0 1')).toBe(true);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/B3K2b w - - 0 1')).toBe(true);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/N3K2n w - - 0 1')).toBe(true);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/B3K2n w - - 0 1')).toBe(true);
  });

  it('rejects rook vs minor, pawns, and extra material', () => {
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/R3K2b w - - 0 1')).toBe(false);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/4P3/R3K2r w - - 0 1')).toBe(false);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/RR2K2r w - - 0 1')).toBe(false);
    expect(trivialDrawMaterial('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBe(false);
  });
});

describe('engineAcceptsDraw', () => {
  // Rook + pawns each — not trivial, so the quiet/level/deep rule decides.
  const busy = (clock: number) => `4k3/pp6/8/8/8/8/PP6/R3K2r w - - ${clock} 40`;

  it('needs the full quiet spell, a level score, and real depth', () => {
    expect(engineAcceptsDraw({ fen: busy(DRAW_ACCEPT_QUIET_PLIES), scoreCp: DRAW_ACCEPT_CP, depth: DRAW_ACCEPT_MIN_DEPTH })).toBe(true);
    expect(engineAcceptsDraw({ fen: busy(DRAW_ACCEPT_QUIET_PLIES - 1), scoreCp: 0, depth: 30 })).toBe(false);
    expect(engineAcceptsDraw({ fen: busy(DRAW_ACCEPT_QUIET_PLIES), scoreCp: DRAW_ACCEPT_CP + 1, depth: 30 })).toBe(false);
    expect(engineAcceptsDraw({ fen: busy(DRAW_ACCEPT_QUIET_PLIES), scoreCp: -DRAW_ACCEPT_CP, depth: DRAW_ACCEPT_MIN_DEPTH - 1 })).toBe(false);
    expect(engineAcceptsDraw({ fen: busy(DRAW_ACCEPT_QUIET_PLIES), scoreCp: 0, depth: null })).toBe(false);
  });

  it('accepts textbook material regardless of the clock', () => {
    expect(engineAcceptsDraw({ fen: '4k3/8/8/8/8/8/8/R3K2r w - - 0 1', scoreCp: 80, depth: 5 })).toBe(true);
    expect(engineAcceptsDraw({ fen: '4k3/8/8/8/8/8/8/R3K2b w - - 0 1', scoreCp: 0, depth: 30 })).toBe(false);
  });
});

describe('playoutStartProblem', () => {
  const IN_CHECK = 'r4n1R/5k2/2R1p3/3pPp2/3P1P2/1P4P1/8/rK6 w - - 0 40';

  it('accepts a start with the user to move, in check included', () => {
    expect(playoutStartProblem(IN_CHECK, 'white')).toBeNull();
  });

  it('flags the opponent to move, a finished game and a corrupt FEN', () => {
    expect(playoutStartProblem(IN_CHECK, 'black')).toBe('wrong-side');
    expect(playoutStartProblem('4R1k1/5ppp/8/8/8/8/8/K7 b - - 0 1', 'black')).toBe('game-over');
    expect(playoutStartProblem('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 'black')).toBe('game-over');
    expect(playoutStartProblem('nonsense', 'white')).toBe('invalid-fen');
  });
});
