import { describe, expect, it } from 'vitest';
import {
  classifyReviewMove,
  evalSeries,
  gameAccuracy,
  isSacrifice,
  moveAccuracy,
  pickKeyMoves,
  scoreAnswer,
  type ReviewPly,
} from './reviewLogic';

// The iOS port (ios/PatternChessTests/ReviewLogicTests.swift) copies these cases.

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function ply(index: number, evalBefore: number, evalAfter: number, over: Partial<ReviewPly> = {}): ReviewPly {
  return {
    index,
    fenBefore: START,
    fenAfter: START,
    san: 'e4',
    uci: 'e2e4',
    mover: index % 2 === 0 ? 'white' : 'black',
    evalBefore,
    evalAfter,
    bestMove: 'e2e4',
    ...over,
  };
}

describe('isSacrifice', () => {
  it('a bishop left where a pawn takes it is a sacrifice', () => {
    // 1.e4 e5 2.Bc4 … Bxf7+ with the king able to take: Kxf7 and nothing takes back.
    expect(isSacrifice('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3', 'c4f7')).toBe(true);
  });

  it('a defended equal trade is not', () => {
    // Nxe5 Nxe5 with nothing gained: a knight for a pawn, but Qh5 is not involved; use a plain recapturable trade.
    expect(isSacrifice('rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3', 'c3d5')).toBe(false);
  });

  it('pawns never count', () => {
    expect(isSacrifice('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4e5')).toBe(false);
  });
});

describe('classifyReviewMove', () => {
  it('uses the winning-chances thresholds', () => {
    expect(classifyReviewMove(ply(0, 0, 0))).toBe('good');
    expect(classifyReviewMove(ply(0, 0, 120))).toBe('inaccuracy'); // ~11% lost
    expect(classifyReviewMove(ply(0, 0, 200))).toBe('mistake');
    expect(classifyReviewMove(ply(0, 0, 400))).toBe('blunder');
  });

  it('a sound sacrifice from a level position is brilliant', () => {
    const p = ply(4, 30, -30, {
      fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3',
      uci: 'c4f7',
    });
    expect(classifyReviewMove(p)).toBe('brilliant');
    // From a won position it is just good.
    expect(classifyReviewMove({ ...p, evalBefore: 900, evalAfter: -900 })).toBe('good');
  });
});

describe('pickKeyMoves', () => {
  it('takes your worst moves, a punished mistake, a miss of theirs, and fills to five in game order', () => {
    const opening = [0, 1, 2, 3].map((i) => ply(i, 20, -20));
    const plies = [
      ...opening,
      ply(4, 20, -20, { book: true }),
      ply(5, 20, -10),
      ply(6, 10, 300), // your blunder
      ply(7, 300, -300),
      ply(8, 20, -10), // you go on
      ply(9, 10, 400), // their blunder
      ply(10, 400, -380), // you punish it (kept)
      ply(11, 380, -390),
      ply(12, 390, -100), // your mistake
      ply(13, 100, -90),
      ply(14, 90, -80),
    ];
    const keys = pickKeyMoves(plies, 'white');
    expect(keys).toHaveLength(5);
    expect(keys.map((k) => k.ply.index)).toEqual([...keys.map((k) => k.ply.index)].sort((a, b) => a - b));
    expect(keys.some((k) => k.ply.index < 5)).toBe(false); // opening + book
    const kinds = new Map(keys.map((k) => [k.ply.index, k.kind]));
    expect(kinds.get(6)).toBe('yourMistake');
    expect(kinds.get(12)).toBe('yourMistake');
    expect(kinds.get(10)).toBe('yourBest');
    expect(keys.find((k) => k.ply.index === 6)?.askBetter).toBe(true);
  });

  it('skips decided positions', () => {
    const plies = [0, 1, 2, 3].map((i) => ply(i, 20, -20));
    plies.push(ply(4, 900, -900), ply(5, 900, -900), ply(6, 10, 300));
    expect(pickKeyMoves(plies, 'white').map((k) => k.ply.index)).toEqual([6]);
  });
});

describe('scoring and accuracy', () => {
  it('scores exact 2, neighbour 1', () => {
    expect(scoreAnswer('blunder', 'blunder')).toBe(2);
    expect(scoreAnswer('mistake', 'blunder')).toBe(1);
    expect(scoreAnswer('good', 'blunder')).toBe(0);
  });

  it('accuracy is 100 for a kept position and falls with the drop', () => {
    expect(moveAccuracy(60, 60)).toBeCloseTo(100, 0);
    expect(moveAccuracy(60, 30)).toBeLessThan(30);
    const perfect = [ply(0, 0, 0), ply(1, 0, 0), ply(2, 0, 0)];
    expect(gameAccuracy(perfect, 'white')).toBeGreaterThan(98);
    expect(gameAccuracy(perfect, 'black')).toBeGreaterThan(98);
  });

  it('the eval series is White\'s win%', () => {
    const [a, b] = evalSeries([ply(0, 0, -300), ply(1, -300, -300)]);
    expect(a).toBeGreaterThan(70); // White went up
    expect(b).toBeLessThan(30); // Black turned it around
  });
});
