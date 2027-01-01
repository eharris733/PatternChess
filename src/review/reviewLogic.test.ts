import { describe, expect, it } from 'vitest';
import {
  asksForAlternative,
  betterMessage,
  canSaveToTraining,
  classifyReviewMove,
  evalBarWhite,
  evalSeries,
  formatEval,
  gameAccuracy,
  isRecapture,
  isSacrifice,
  judgeBetter,
  evalChangeText,
  materialSacrificed,
  moveAccuracy,
  moveQualityLabel,
  revealLine,
  needsSecondBest,
  pickKeyMoves,
  REVIEW_CLASSES,
  scoreAnswer,
  seeGain,
  terminalState,
  trainingRowForPly,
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

// Real positions, evals from native Stockfish 17 (depth 16–24).
/** Legal's trap: 1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6? 5.Nxe5! (+2.2; next best d4 +0.95). */
const LEGAL = 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5';
/** Kasparov–Topalov, Wijk aan Zee 1999: 24.Rxd4!! (−0.34; next best Nc6 −0.95). */
const KASPAROV = 'b2r3r/k4p1p/p2q1np1/NppP4/3p1Q2/P4PPB/1PP4P/1K1RR3 w - - 0 24';
/** Blackburne Shilling: after 5.Nxf7?, 5…Qxg2! is the only move (+7.0; next best Qh4 −4.0). */
const SHILLING = 'r1b1kbnr/pppp1Npp/8/6q1/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 5';
/** King and pawn: only Kd3 wins (+6.6; everything else draws). */
const KP = '8/8/8/3k4/8/8/2KP4/8 w - - 0 1';

describe('exchange evaluation', () => {
  it('a bishop left where the king takes it is a sacrifice', () => {
    // 1.e4 e5 2.Bc4 … Bxf7+ with the king able to take: Kxf7 and nothing takes back.
    expect(isSacrifice('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3', 'c4f7')).toBe(true);
  });

  it('a defended trade is not', () => {
    expect(isSacrifice('rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3', 'c3d5')).toBe(false);
  });

  it('pawns never count', () => {
    expect(isSacrifice('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4e5')).toBe(false);
  });

  it('counts the whole exchange, not just the first capture', () => {
    // Rxd4: cxd4 Qxd4 — a rook for two pawns, three pawns down.
    expect(materialSacrificed(KASPAROV, 'd1d4')).toBe(3);
    // Nxe5 unpins and leaves the queen to Bxd1 (Kxd1): a queen for a bishop and a pawn.
    expect(materialSacrificed(LEGAL, 'f3e5')).toBe(5);
    // A pawn on e5 defended by a pawn: taking with the knight loses it; the queen behind doesn't help.
    expect(seeGain('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 2', 'e5')).toBe(1);
  });
});

describe('pieces left hanging', () => {
  // A knight on e5 guarded only by the d4 pawn, with a black rook on e6.
  const GUARDED = '4k3/8/4r3/4N3/3P4/8/8/4K3 w - - 0 1';

  it('a defender walking away counts what it leaves hanging', () => {
    expect(materialSacrificed(GUARDED, 'd4d5')).toBe(3);
    expect(materialSacrificed(GUARDED, 'e1e2')).toBe(0);
  });

  it('a piece that was already hanging is not a new sacrifice', () => {
    expect(materialSacrificed('4k3/8/4r3/4N3/8/8/8/4K3 w - - 0 1', 'e1d2')).toBe(0);
  });

  it('an only move that gives up a pawn is brilliant, any other pawn push is not', () => {
    // d3-d4 stops guarding e4, which the b7 bishop then takes: a pawn.
    const fen = '4k3/1b6/8/8/4P3/3P4/8/4K3 w - - 0 1';
    expect(materialSacrificed(fen, 'd3d4')).toBe(1);
    const p = ply(10, 40, -40, { fenBefore: fen, uci: 'd3d4', bestMove: 'd3d4' });
    expect(classifyReviewMove({ ...p, secondBestEval: -200 })).toBe('brilliant');
    expect(classifyReviewMove({ ...p, secondBestEval: 30 })).toBe('good');
  });
});

describe('classifyReviewMove', () => {
  it('an only move that gives up a pawn is brilliant', () => {
    // Bxf7+ in a position where the bishop is defended once: Kxf7 costs a pawn's worth less, but it's the only move.
    const p = ply(10, 40, -40, {
      fenBefore: '4k3/8/4r3/4N3/3P4/8/8/4K3 w - - 0 1',
      uci: 'd4d5',
      bestMove: 'd4d5',
    });
    // Three pawns' worth on its own: brilliant without the search.
    expect(classifyReviewMove(p)).toBe('brilliant');
  });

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
    // Already +3 is won enough (audit 3.10); just under it still counts.
    expect(classifyReviewMove({ ...p, evalBefore: 300, evalAfter: -300, bestMove: 'c4f7' })).toBe('good');
    expect(classifyReviewMove({ ...p, evalBefore: 290, evalAfter: -290, bestMove: 'c4f7' })).toBe('brilliant');
    // Leaving the mover clearly worse isn't brilliant either.
    expect(classifyReviewMove({ ...p, evalBefore: -250, evalAfter: 250, bestMove: 'c4f7' })).toBe('good');
  });

  it('real brilliancies fire: Legal\'s Nxe5 and Kasparov\'s Rxd4', () => {
    expect(
      classifyReviewMove(ply(8, 222, -235, { fenBefore: LEGAL, uci: 'f3e5', san: 'Nxe5', bestMove: 'f3e5', secondBestEval: 95 })),
    ).toBe('brilliant');
    expect(
      classifyReviewMove(ply(46, -34, 32, { fenBefore: KASPAROV, uci: 'd1d4', san: 'Rxd4', bestMove: 'd1d4', secondBestEval: -95 })),
    ).toBe('brilliant');
    // The engine's move counts even when the depth-12 numbers drift past 3%.
    expect(classifyReviewMove(ply(46, -34, 90, { fenBefore: KASPAROV, uci: 'd1d4', bestMove: 'd1d4' }))).toBe('brilliant');
    // Not the engine's move and more than 5% worse: just good.
    expect(classifyReviewMove(ply(46, -34, 120, { fenBefore: KASPAROV, uci: 'd1d4', bestMove: 'a5c6' }))).toBe('good');
  });

  it('the only good move is great', () => {
    expect(
      classifyReviewMove(ply(9, 705, -740, { fenBefore: SHILLING, uci: 'g5g2', san: 'Qxg2', mover: 'black', bestMove: 'g5g2', secondBestEval: -403 })),
    ).toBe('great');
    const kd3 = ply(60, 659, -685, { fenBefore: KP, uci: 'c2d3', san: 'Kd3', bestMove: 'c2d3', secondBestEval: 0 });
    expect(classifyReviewMove(kd3)).toBe('great');
    // Not when other moves are nearly as good, not a take-back, not without the search.
    expect(classifyReviewMove({ ...kd3, secondBestEval: 600 })).toBe('good');
    expect(classifyReviewMove({ ...kd3, recapture: true })).toBe('good');
    expect(classifyReviewMove({ ...kd3, secondBestEval: null })).toBe('good');
    // Not from a lost position.
    expect(classifyReviewMove({ ...kd3, evalBefore: -500, evalAfter: 500, secondBestEval: -900 })).toBe('good');
  });

  it('asks for the second-best search only when the player found the engine\'s move', () => {
    const p = ply(60, 659, -685, { fenBefore: KP, uci: 'c2d3', bestMove: 'c2d3' });
    expect(needsSecondBest(p)).toBe(true);
    expect(needsSecondBest({ ...p, bestMove: 'c2c3' })).toBe(false);
    expect(needsSecondBest({ ...p, recapture: true })).toBe(false);
    expect(needsSecondBest({ ...p, book: true })).toBe(false);
    expect(needsSecondBest({ ...p, index: 2 })).toBe(false);
    expect(needsSecondBest({ ...p, evalBefore: 2500 })).toBe(false);
    // A forced move (one legal move) is never great.
    expect(needsSecondBest({ ...p, fenBefore: '7k/8/8/8/8/8/6q1/7K w - - 0 1', uci: 'h1g2', bestMove: 'h1g2' })).toBe(false);
  });

  it('spots a take-back', () => {
    const prev = { fenBefore: 'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3', uci: 'c3d5' };
    const dxd5 = { fenBefore: 'rnbqkb1r/pppp1ppp/5n2/3Np3/4P3/8/PPPP1PPP/R1BQKBNR b KQkq - 3 3', uci: 'f6d5' };
    expect(isRecapture(prev, dxd5)).toBe(false); // Nd5 didn't capture
    const nxd5 = { fenBefore: 'rnbqkb1r/ppp2ppp/5n2/3pp3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4', uci: 'e4d5' };
    const reply = { fenBefore: 'rnbqkb1r/ppp2ppp/5n2/3Pp3/8/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 4', uci: 'f6d5' };
    expect(isRecapture(nxd5, reply)).toBe(true);
    expect(isRecapture(undefined, reply)).toBe(false);
  });
});

describe('pickKeyMoves', () => {
  const plies = () => {
    const opening = [0, 1, 2, 3].map((i) => ply(i, 20, -20));
    return [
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
  };

  it('takes your worst moves, a punished mistake, a miss of theirs, and fills to five in game order', () => {
    const keys = pickKeyMoves(plies(), 'white');
    expect(keys).toHaveLength(5);
    expect(keys.map((k) => k.ply.index)).toEqual([...keys.map((k) => k.ply.index)].sort((a, b) => a - b));
    expect(keys.some((k) => k.ply.index < 5)).toBe(false); // opening + book
    const kinds = new Map(keys.map((k) => [k.ply.index, k.kind]));
    expect(kinds.get(6)).toBe('yourMistake');
    expect(kinds.get(12)).toBe('yourMistake');
    expect(kinds.get(10)).toBe('yourBest');
    expect(keys.find((k) => k.ply.index === 6)?.mine).toBe(true);
  });

  it('against a bot asks only about your moves', () => {
    const keys = pickKeyMoves(plies(), 'white', { onlyMine: true });
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.ply.mover === 'white' && k.mine)).toBe(true);
    expect(keys.some((k) => k.kind === 'theirMiss')).toBe(false);
    const kinds = new Map(keys.map((k) => [k.ply.index, k.kind]));
    expect(kinds.get(6)).toBe('yourMistake');
    expect(kinds.get(12)).toBe('yourMistake');
  });

  it('a great move counts among your best', () => {
    const p = [0, 1, 2, 3].map((i) => ply(i, 20, -20));
    p.push(ply(4, 30, -30, { secondBestEval: -200 }), ply(5, 30, -30), ply(6, 30, -30));
    const keys = pickKeyMoves(p, 'white');
    expect(keys.find((k) => k.ply.index === 4)).toMatchObject({ kind: 'yourBest', verdict: 'great' });
  });

  it('skips decided positions', () => {
    const p = [0, 1, 2, 3].map((i) => ply(i, 20, -20));
    p.push(ply(4, 900, -900), ply(5, 900, -900), ply(6, 10, 300));
    expect(pickKeyMoves(p, 'white').map((k) => k.ply.index)).toEqual([6]);
  });
});

describe('what would you play instead', () => {
  it('is asked exactly when it is your move and you called it bad', () => {
    for (const c of REVIEW_CLASSES) {
      expect(asksForAlternative({ mine: true }, c)).toBe(c === 'inaccuracy' || c === 'mistake' || c === 'blunder');
      expect(asksForAlternative({ mine: false }, c)).toBe(false);
    }
  });

  it('judges the alternative honestly', () => {
    const base = { playedUci: 'e2e4', bestUci: 'd2d4', playedLoss: 20 };
    expect(judgeBetter({ ...base, altUci: 'd2d4', altLoss: 7 })).toMatchObject({ outcome: 'best', ok: true, altLoss: 0 });
    expect(judgeBetter({ ...base, altUci: 'g1f3', altLoss: 4 })).toMatchObject({ outcome: 'holds', ok: true });
    expect(judgeBetter({ ...base, altUci: 'g1f3', altLoss: 12 })).toMatchObject({ outcome: 'better', ok: false });
    expect(judgeBetter({ ...base, altUci: 'g1f3', altLoss: 30 })).toMatchObject({ outcome: 'worse', ok: false });
    expect(judgeBetter({ ...base, altUci: 'e2e4', altLoss: 0 })).toMatchObject({ outcome: 'same', ok: false, altLoss: 20 });
    // The move played was fine after all.
    const fine = { playedUci: 'e2e4', bestUci: 'd2d4', playedLoss: 2 };
    expect(judgeBetter({ ...fine, altUci: 'e2e4', altLoss: 0 })).toMatchObject({ outcome: 'same', ok: true, originalFine: true });
    expect(judgeBetter({ ...fine, altUci: 'g1f3', altLoss: 20 })).toMatchObject({ outcome: 'worse', originalFine: true });
  });

  it('says so in words, without percentages', () => {
    const fine = { playedUci: 'e2e4', bestUci: 'd2d4', playedLoss: 2 };
    expect(betterMessage(judgeBetter({ ...fine, altUci: 'g1f3', altLoss: 3 }), 'Nf3', 'e4')).toBe(
      'e4 was fine. Nf3 is also one of the best moves.',
    );
    expect(betterMessage(judgeBetter({ ...fine, altUci: 'g1f3', altLoss: 20 }), 'Nf3', 'e4')).toBe(
      'e4 was fine. Nf3 would be a mistake here.',
    );
    expect(betterMessage(judgeBetter({ ...fine, altUci: 'e2e4', altLoss: 0 }), 'e4', 'e4')).toBe('e4 is the move you played, and it was fine.');
    const bad = { playedUci: 'e2e4', bestUci: 'd2d4', playedLoss: 20 };
    expect(betterMessage(judgeBetter({ ...bad, altUci: 'd2d4', altLoss: 0 }), 'd4', 'e4')).toBe("d4 is the engine's move.");
    expect(betterMessage(judgeBetter({ ...bad, altUci: 'g1f3', altLoss: 4 }), 'Nf3', 'e4')).toBe('Nf3 is also one of the best moves.');
    expect(betterMessage(judgeBetter({ ...bad, altUci: 'g1f3', altLoss: 12 }), 'Nf3', 'e4')).toBe(
      'Nf3 is better than e4, but the engine finds a stronger move.',
    );
    expect(betterMessage(judgeBetter({ ...bad, altUci: 'g1f3', altLoss: 30 }), 'Nf3', 'e4')).toBe("Nf3 doesn't fix it either.");
  });
});

describe('reveal wording', () => {
  it('names the move quality plainly', () => {
    expect(revealLine(ply(10, 30, -30), 'good', 'e4')).toBe('This was the best move in the position.');
    expect(revealLine(ply(10, 30, -20, { bestMove: 'd2d4' }), 'good', 'd4')).toBe('One of the best moves.');
    expect(revealLine(ply(10, 30, 60, { bestMove: 'd2d4' }), 'good', 'd4')).toBe('A solid move. The engine preferred d4.');
    expect(revealLine(ply(10, 30, -30), 'brilliant', 'e4')).toBe('Brilliant. A real sacrifice, and the best move.');
  });

  it('says what the only move kept', () => {
    expect(revealLine(ply(10, 400, -400), 'great', 'e4')).toBe('This was the only move to keep the advantage.');
    expect(revealLine(ply(10, 0, 0), 'great', 'e4')).toBe('This was the only move to keep the balance.');
    expect(revealLine(ply(10, -300, 300), 'great', 'e4')).toBe('This was the only move to stay in the game.');
  });

  it('describes what a bad move did, then the move', () => {
    expect(revealLine(ply(10, 500, 0, { bestMove: 'd2d4' }), 'blunder', 'd4')).toBe('This threw away the win. d4 was the move.');
    expect(revealLine(ply(10, 0, 500, { bestMove: 'd2d4' }), 'blunder', 'd4')).toBe(
      'This turned an equal position into a losing one. d4 was the move.',
    );
    expect(revealLine(ply(10, 150, 0, { bestMove: 'd2d4' }), 'mistake', 'd4')).toBe('This let your opponent back in. d4 was the move.');
    expect(revealLine(ply(10, 150, 0, { bestMove: 'd2d4' }), 'mistake', 'd4', false)).toBe('This let you back in. d4 was the move.');
  });

  it('labels quality and prints evals from White', () => {
    expect(moveQualityLabel(ply(10, 30, -30), 'good')).toBe('Best');
    expect(moveQualityLabel(ply(10, 30, -20, { bestMove: 'd2d4' }), 'good')).toBe('Excellent');
    expect(moveQualityLabel(ply(10, 30, 120, { bestMove: 'd2d4' }), 'inaccuracy')).toBe('Inaccuracy');
    expect(evalChangeText(ply(11, 50, -20, { mover: 'black' }))).toBe('-0.5 → -0.2');
    expect(evalChangeText(ply(10, 120, -90))).toBe('+1.2 → +0.9');
  });
});

describe('save to training', () => {
  const mistake = ply(20, 50, 250, {
    fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 13',
    uci: 'c4f7',
    bestMove: 'd2d3',
    pv: ['d2d3', 'g8f6'],
    replyPv: ['e8f7', 'd2d4'],
  });

  it('only your moves where the engine wanted another', () => {
    expect(canSaveToTraining(mistake, 'white')).toBe(true);
    expect(canSaveToTraining(mistake, 'black')).toBe(false);
    expect(canSaveToTraining({ ...mistake, bestMove: 'c4f7' }, 'white')).toBe(false);
    expect(canSaveToTraining({ ...mistake, bestMove: null }, 'white')).toBe(false);
  });

  it('builds the blunders row', () => {
    const row = trainingRowForPly(mistake, 'g1', 12, '2026-11-29T00:00:00.000Z');
    expect(row).toEqual({
      game_id: 'g1',
      fen: mistake.fenBefore,
      move_number: 13,
      played_move: 'c4f7',
      correct_moves: [{ move: 'd2d3', eval: 50 }],
      eval_before: 50,
      eval_after: 250,
      eval_swing: 26,
      side_to_move: 'white',
      phase: 'middlegame',
      kind: 'tactic',
      solution_line: { pv: ['d2d3', 'g8f6'], playedPv: ['e8f7', 'd2d4'], v: 1 },
      analysis_depth: 12,
    });
    // A move under the inaccuracy line is kept from the deepening pass's retire bar.
    const small = trainingRowForPly({ ...mistake, evalAfter: -30, pv: [] }, 'g1', 12, '2026-11-29T00:00:00.000Z');
    expect(small.deepened_at).toBe('2026-11-29T00:00:00.000Z');
    expect(small.solution_line.pv).toEqual(['d2d3']);
  });
});

describe('scoring and accuracy', () => {
  it('scores exact 2, neighbour 1', () => {
    expect(scoreAnswer('blunder', 'blunder')).toBe(2);
    expect(scoreAnswer('mistake', 'blunder')).toBe(1);
    expect(scoreAnswer('good', 'blunder')).toBe(0);
    expect(scoreAnswer('great', 'brilliant')).toBe(1);
    expect(scoreAnswer('good', 'brilliant')).toBe(0);
  });

  it('accuracy is 100 for a kept position and falls with the drop', () => {
    expect(moveAccuracy(60, 60)).toBeCloseTo(100, 0);
    expect(moveAccuracy(60, 30)).toBeLessThan(30);
    const perfect = [ply(0, 0, 0), ply(1, 0, 0), ply(2, 0, 0)];
    expect(gameAccuracy(perfect, 'white')).toBeGreaterThan(98);
    expect(gameAccuracy(perfect, 'black')).toBeGreaterThan(98);
  });

  it("the eval series is White's win%", () => {
    const [a, b] = evalSeries([ply(0, 0, -300), ply(1, -300, -300)]);
    expect(a).toBeGreaterThan(70); // White went up
    expect(b).toBeLessThan(30); // Black turned it around
  });

  it('formats evals from White\'s side', () => {
    expect(formatEval(80, 'white')).toBe('+0.8');
    expect(formatEval(80, 'black')).toBe('-0.8');
    expect(formatEval(0, 'white')).toBe('0.0');
    expect(formatEval(9997, 'white')).toBe('#3');
    expect(formatEval(9998, 'black')).toBe('#-2');
  });
});

// Final positions: Black mated (back rank), White mated (fool's mate), Black stalemated, bare kings.
const BLACK_MATED = '3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1';
const BLACK_MATED_BEFORE = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
const WHITE_MATED = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
const STALEMATE = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
const BARE_KINGS = '8/8/8/4k3/8/8/3K4/8 w - - 0 1';

describe('finished games', () => {
  it('knows checkmate, stalemate and draws by rule', () => {
    expect(terminalState(BLACK_MATED)).toBe('checkmate');
    expect(terminalState(WHITE_MATED)).toBe('checkmate');
    expect(terminalState(STALEMATE)).toBe('stalemate');
    expect(terminalState(BARE_KINGS)).toBe('draw');
    expect(terminalState(START)).toBeNull();
    expect(terminalState('not a fen')).toBeNull();
  });

  it('the engine\'s mate 0 reads Checkmate, never #0', () => {
    expect(formatEval(-10000, 'black')).toBe('Checkmate');
    expect(formatEval(-10000, 'white')).toBe('Checkmate');
    expect(formatEval(-10000, 'black', 'Jaque mate')).toBe('Jaque mate');
  });

  it('the mating move reads "#1 → Checkmate"', () => {
    const mate = ply(40, 9999, -10000, { fenBefore: BLACK_MATED_BEFORE, fenAfter: BLACK_MATED, san: 'Rd8#', uci: 'd1d8' });
    expect(evalChangeText(mate)).toBe('#1 → Checkmate');
    // Without the position it still never says #0.
    expect(evalChangeText({ evalBefore: 9999, evalAfter: -10000, mover: 'white' })).toBe('#1 → Checkmate');
    const stale = ply(40, 900, 0, { fenAfter: STALEMATE });
    expect(evalChangeText(stale)).toBe('+9.0 → Stalemate');
  });

  it('the eval bar is full for the side that mated and level for a draw', () => {
    expect(evalBarWhite(BLACK_MATED, null)).toBe(100);
    expect(evalBarWhite(BLACK_MATED, 0)).toBe(100);
    expect(evalBarWhite(WHITE_MATED, null)).toBe(0);
    expect(evalBarWhite(STALEMATE, null)).toBe(50);
    expect(evalBarWhite(BARE_KINGS, 300)).toBe(50);
    expect(evalBarWhite(START, null)).toBe(50);
    expect(evalBarWhite(START, 300)).toBeGreaterThan(70);
    expect(evalBarWhite('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 300)).toBeLessThan(30);
  });

  it('the eval graph ends at the top, bottom or middle when the game ends on the board', () => {
    const lead = ply(38, 0, 0, { mover: 'white' });
    expect(evalSeries([lead, ply(39, 0, 50, { mover: 'black', fenAfter: BLACK_MATED_BEFORE }), ply(40, 9999, -10000, { fenAfter: BLACK_MATED })]).at(-1)).toBe(100);
    expect(evalSeries([lead, ply(39, 0, 0, { mover: 'black', fenAfter: WHITE_MATED })]).at(-1)).toBe(0);
    // An engine that missed the mate can't drag the last point down.
    expect(evalSeries([lead, ply(40, 9999, 0, { fenAfter: BLACK_MATED })]).at(-1)).toBe(100);
    expect(evalSeries([lead, ply(40, 900, 0, { fenAfter: STALEMATE })]).at(-1)).toBe(50);
  });
});
