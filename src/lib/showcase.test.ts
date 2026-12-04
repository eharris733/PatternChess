import { describe, expect, it } from 'vitest';
import type { Blunder } from '../models/blunder';
import {
  SHOWCASE_POSITIONS,
  EASY_FIND_BONUS,
  inShowcase,
  isAttackingMiss,
  isEasyFind,
  leadWith,
  rankShowcase,
  showcaseOrder,
  showcaseScore,
} from './showcase';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function b(overrides: Partial<Blunder> = {}): Blunder {
  return {
    id: 'b1',
    gameId: null,
    fen: START,
    moveNumber: 20,
    playedMove: 'e2e4',
    correctMoves: [],
    evalBefore: 0,
    evalAfter: 0,
    evalSwing: 20,
    sideToMove: 'white',
    cycleNumber: 0,
    lastDrilledAt: null,
    nextDrillAt: null,
    timesCorrect: 0,
    timesAttempted: 0,
    lastDrillFailed: false,
    createdAt: new Date('2026-11-30T12:00:00Z'),
    phase: 'middlegame',
    solutionLine: null,
    motifs: [],
    kind: 'tactic',
    drillData: null,
    analysisDepth: null,
    ...overrides,
  } as Blunder;
}

describe('showcaseScore', () => {
  it('starts from the swing', () => {
    expect(showcaseScore(b({ evalSwing: 33 }))).toBe(33);
  });

  it('ranks a missed attacking shot above a quiet defensive move of the same swing', () => {
    const attack = showcaseScore(b({ motifs: ['missedFork'] }));
    const defence = showcaseScore(b({ motifs: ['allowedFork', 'defensiveMistake'] }));
    expect(attack).toBe(45);
    expect(defence).toBe(0);
  });

  it('gives mates and free pieces the extra bonus', () => {
    expect(showcaseScore(b({ motifs: ['hangingPiece'] }))).toBe(55);
    expect(showcaseScore(b({ motifs: ['missedMate'] }))).toBe(55);
    // A forced mate counts even without a motif tag.
    expect(showcaseScore(b({ evalBefore: 9995 }))).toBe(55);
  });

  it('prefers a one-move answer over a longer forcing line', () => {
    const short = b({ evalBefore: 9995, solutionLine: { pv: ['e2e4'], playedPv: [], v: 1 } });
    const long = b({ evalBefore: 9995, solutionLine: { pv: ['e2e4', 'e7e5', 'd1h5'], playedPv: [], v: 1 } });
    expect(showcaseScore(short) - showcaseScore(long)).toBe(10);
  });
});

describe('isEasyFind', () => {
  // White to move, the black queen on d5 hangs to Qxd5.
  const HUNG_QUEEN = '4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1';
  const capture = { pv: ['d1d5'], playedPv: [], v: 1 as const };

  it('is a one-move capture, check or short mate', () => {
    expect(isEasyFind(b({ fen: HUNG_QUEEN, solutionLine: capture }))).toBe(true);
    expect(isEasyFind(b({ fen: HUNG_QUEEN, correctMoves: [{ move: 'd1d5', eval: 900 }] }))).toBe(true);
    expect(isEasyFind(b({ evalBefore: 9999 }))).toBe(true);
  });

  it('is not a quiet move or a longer line', () => {
    expect(isEasyFind(b({ solutionLine: { pv: ['e2e4'], playedPv: [], v: 1 } }))).toBe(false);
    expect(isEasyFind(b({ evalBefore: 9995, solutionLine: { pv: ['e2e4', 'e7e5', 'd1h5'], playedPv: [], v: 1 } }))).toBe(false);
  });

  it('ranks a hung queen above a quiet move of the same swing, never above a much bigger swing', () => {
    const easy = b({ id: 'easy', fen: HUNG_QUEEN, solutionLine: capture, evalSwing: 30 });
    const quiet = b({ id: 'quiet', solutionLine: { pv: ['e2e4'], playedPv: [], v: 1 }, evalSwing: 30 });
    expect(showcaseScore(easy) - showcaseScore(quiet)).toBe(EASY_FIND_BONUS);
    const huge = b({ id: 'huge', evalSwing: 60 });
    const smallEasy = b({ id: 'small-easy', fen: HUNG_QUEEN, solutionLine: capture, evalSwing: 20 });
    expect(rankShowcase([smallEasy, huge]).map((r) => r.id)).toEqual(['huge', 'small-easy']);
  });
});

describe('isAttackingMiss', () => {
  it('is true for missed* tags and forced mates only', () => {
    expect(isAttackingMiss(b({ motifs: ['missedPin'] }))).toBe(true);
    expect(isAttackingMiss(b({ motifs: ['leftPieceHanging'] }))).toBe(false);
    expect(isAttackingMiss(b({ evalBefore: 9990 }))).toBe(true);
  });
});

describe('rankShowcase', () => {
  it('puts the biggest attacking swing first and keeps input order on ties', () => {
    const rows = [
      b({ id: 'small', evalSwing: 18 }),
      b({ id: 'defence', evalSwing: 50, motifs: ['defensiveMistake'] }),
      b({ id: 'mate', evalSwing: 40, motifs: ['missedMate'] }),
      b({ id: 'tieA', evalSwing: 25 }),
      b({ id: 'tieB', evalSwing: 25 }),
    ];
    expect(rankShowcase(rows).map((r) => r.id)).toEqual(['mate', 'defence', 'tieA', 'tieB', 'small']);
  });

  it('avoids two positions from the same game in a row', () => {
    const rows = [
      b({ id: 'g1a', gameId: 'g1', evalSwing: 60 }),
      b({ id: 'g1b', gameId: 'g1', evalSwing: 55 }),
      b({ id: 'g2a', gameId: 'g2', evalSwing: 30 }),
    ];
    expect(rankShowcase(rows).map((r) => r.id)).toEqual(['g1a', 'g2a', 'g1b']);
  });

  it('falls back to the same game when nothing else is left', () => {
    const rows = [b({ id: 'x', gameId: 'g1', evalSwing: 60 }), b({ id: 'y', gameId: 'g1', evalSwing: 50 })];
    expect(rankShowcase(rows).map((r) => r.id)).toEqual(['x', 'y']);
  });
});

describe('showcaseOrder', () => {
  it('ranks new tactics and leaves reviews, endgames and openings after them in their order', () => {
    const queue = [
      b({ id: 'review', timesAttempted: 2, cycleNumber: 1 }),
      b({ id: 'endgame', kind: 'endgame', evalSwing: 90 }),
      b({ id: 'small', evalSwing: 16 }),
      b({ id: 'opening', kind: 'opening', evalSwing: 80 }),
      b({ id: 'big', evalSwing: 70 }),
    ];
    expect(showcaseOrder(queue).map((r) => r.id)).toEqual(['big', 'small', 'review', 'endgame', 'opening']);
  });
});

describe('leadWith', () => {
  it('moves the given ids to the front in the given order and skips unknown ids', () => {
    const queue = [b({ id: 'a' }), b({ id: 'b' }), b({ id: 'c' }), b({ id: 'd' })];
    expect(leadWith(queue, ['c', 'zz', 'a']).map((r) => r.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(leadWith(queue, [])).toBe(queue);
  });
});

describe('inShowcase', () => {
  it('holds until SHOWCASE_POSITIONS first-attempt positions are trained', () => {
    expect(inShowcase(0)).toBe(true);
    expect(inShowcase(undefined)).toBe(false);
    expect(inShowcase(null)).toBe(false);
    expect(inShowcase(SHOWCASE_POSITIONS - 1)).toBe(true);
    expect(inShowcase(SHOWCASE_POSITIONS)).toBe(false);
  });
});
