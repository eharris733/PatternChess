import { describe, expect, it } from 'vitest';
import { answerFact, describeRefutation, lineFromUci } from './describeRefutation';

function facts(fen: string, wrongUci: string, replyUci: string[], evalBefore?: number, evalAfter?: number) {
  const [wrong] = lineFromUci(fen, [wrongUci]);
  return { fenBefore: fen, wrong, line: lineFromUci(wrong.fen, replyUci), evalBefore, evalAfter };
}

describe('describeRefutation', () => {
  // Dr. Can: Rd1 or f4? f4 opens the b7 bishop onto the queen on g2.
  const rookOrF4 = '4r1k1/pb3pp1/1p2p2p/2p3b1/8/5PP1/PPP3QP/2R4K w - - 0 1';

  it('names the piece the line wins', () => {
    expect(describeRefutation(facts(rookOrF4, 'f3f4', ['b7g2', 'h1g2', 'g5f6', 'b2b3']))).toBe('Black wins the queen.');
  });

  it('reports a mate the opponent now has', () => {
    expect(describeRefutation(facts(rookOrF4, 'f3f4', ['b7g2'], 600, 9998))).toBe('Black has mate in 2.');
  });

  it('reports a mate the learner let slip', () => {
    // Rh8# was mate; Qxg6+ isn't.
    const fen = '5bR1/3n1Q2/p5pk/1pqPp2p/7P/5BK1/5P2/1b6 w - - 0 1';
    expect(describeRefutation(facts(fen, 'f7g6', ['b1g6'], 9999, 800))).toBe('You had mate in 1.');
  });

  it('says when the line ends in mate', () => {
    // Fool's mate: 2.g4?? Qh4#.
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/5P2/8/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
    expect(describeRefutation(facts(fen, 'g2g4', ['d8h4']))).toBe('Black mates.');
  });

  it('falls back to winning chances, and to nothing', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(describeRefutation(facts(start, 'f2f3', ['e7e5'], 30, -10))).toBeNull();
    expect(describeRefutation(facts(start, 'f2f3', ['e7e5'], 300, 200))).toMatch(/^That gives away \d+% of your winning chances\.$/);
  });
});

describe('answerFact', () => {
  it('names the piece the answer wins', () => {
    // White to play takes the loose queen.
    const fen = '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1';
    expect(answerFact(fen, lineFromUci(fen, ['g4h5']))).toEqual({ kind: 'wins', by: 'white', what: 'queen' });
  });

  it('says mate when the line mates', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 2 3';
    expect(answerFact(fen, lineFromUci(fen, ['h5f7']))).toEqual({ kind: 'mates', by: 'white' });
  });

  it('is null for a quiet answer', () => {
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    expect(answerFact(fen, lineFromUci(fen, ['e2e4']))).toBeNull();
  });
});
