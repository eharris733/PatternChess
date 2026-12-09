import { describe, expect, it } from 'vitest';
import { parseGame } from '../services/pgnParserService';
import { findAnalysisBrilliancies, findReviewBrilliancies } from './brilliancies';
import type { ReviewPly } from './reviewLogic';

// Legal's trap: 1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6 5.Nxe5! (ply 8).
const PGN = '1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 *';

describe('findAnalysisBrilliancies', () => {
  const positions = parseGame(PGN);
  const evals = positions.map((_, i) => ({ scoreCp: i % 2 === 0 ? 30 : -30, bestMove: null as string | null }));
  // Position 8 (White to move): Nxe5 is best, +2.2 before, -2.35 for Black after.
  evals[8] = { scoreCp: 222, bestMove: 'f3e5' };
  evals[9] = { scoreCp: -235, bestMove: 'g4d1' };

  it('finds the sacrifice for the player\'s side only', () => {
    const white = findAnalysisBrilliancies('g1', positions, evals, 'white');
    expect(white).toHaveLength(1);
    expect(white[0]).toMatchObject({ game_id: 'g1', ply: 8, played_san: 'Nxe5', class: 'brilliant', source: 'analysis', sacrifice_pawns: 5 });
    expect(findAnalysisBrilliancies('g1', positions, evals, 'black')).toEqual([]);
    expect(findAnalysisBrilliancies('g1', positions, evals, null)).toEqual([]);
  });
});

describe('findReviewBrilliancies', () => {
  it('keeps the player\'s Brilliant and Great moves', () => {
    const kp: ReviewPly = {
      index: 60, fenBefore: '8/8/8/3k4/8/8/2KP4/8 w - - 0 1', fenAfter: '8/8/8/3k4/8/3K4/3P4/8 b - - 1 1',
      san: 'Kd3', uci: 'c2d3', mover: 'white', evalBefore: 659, evalAfter: -685, bestMove: 'c2d3', secondBestEval: 0,
    };
    expect(findReviewBrilliancies('g1', [kp], 'white')).toEqual([expect.objectContaining({ class: 'great', source: 'review', ply: 60 })]);
    expect(findReviewBrilliancies('g1', [kp], 'black')).toEqual([]);
    expect(findReviewBrilliancies('g1', [{ ...kp, book: true }], 'white')).toEqual([]);
  });
});
