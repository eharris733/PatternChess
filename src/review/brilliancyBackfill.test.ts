import { describe, expect, it } from 'vitest';
import { parseGame } from '../services/pgnParserService';
import { findAnalysisBrilliancies, type PositionScore } from './brilliancies';
import { backfillPlayerSide, brilliancyCandidatePlies, scanGameForBrilliancies, scanStoredGame } from './brilliancyBackfill';
import { materialSacrificed, SKIP_OPENING_PLIES } from './reviewLogic';

// Legal's trap: 5.Nxe5! gives up the queen (ply 8).
const LEGAL = '[White "me"]\n[Black "them"]\n\n1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0';
// The Opera Game: Morphy's sacrifices on b5, d7 and b8.
const OPERA =
  '[White "Morphy"]\n[Black "Duke"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';
// A quiet game: no sacrifices at all.
const QUIET = '[White "a"]\n[Black "b"]\n\n1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 exd5 9. Bd3 Bb7 10. O-O c5 *';

/** Deterministic pseudo-random engine view per FEN; bestMove = the game move about half the time. */
function fakeEngine(positions: ReturnType<typeof parseGame>, seed: number) {
  const played = new Map(positions.map((p) => [p.fen, p.uciMove]));
  const calls: string[] = [];
  const hash = (s: string) => {
    let h = seed;
    for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  };
  const evaluate = async (fen: string): Promise<PositionScore> => {
    calls.push(fen);
    const h = hash(fen);
    return { scoreCp: (h % 900) - 450, bestMove: h % 2 === 0 ? played.get(fen) ?? null : 'a1a2' };
  };
  return { evaluate, calls };
}

describe('brilliancyCandidatePlies', () => {
  it("keeps only the player's sacrifices past the opening", () => {
    const positions = parseGame(LEGAL);
    expect(brilliancyCandidatePlies(positions, 'white')).toContain(8);
    for (const i of brilliancyCandidatePlies(positions, 'white')) {
      expect(i).toBeGreaterThanOrEqual(SKIP_OPENING_PLIES);
      expect(positions[i].sideToMove).toBe('white');
      expect(materialSacrificed(positions[i].fen, positions[i].uciMove!)).toBeGreaterThanOrEqual(2);
    }
    expect(brilliancyCandidatePlies(parseGame(QUIET), 'white')).toEqual([]);
    expect(brilliancyCandidatePlies(positions, null)).toEqual([]);
  });
});

describe('scanGameForBrilliancies', () => {
  it('finds exactly what findAnalysisBrilliancies finds from the same evals', async () => {
    let hits = 0;
    for (const pgn of [LEGAL, OPERA, QUIET]) {
      const positions = parseGame(pgn);
      for (const side of ['white', 'black'] as const) {
        for (let seed = 1; seed <= 40; seed++) {
          const full = fakeEngine(positions, seed);
          const evals = await Promise.all(positions.map((p) => full.evaluate(p.fen)));
          const expected = findAnalysisBrilliancies('g', positions, evals, side);
          const cheap = fakeEngine(positions, seed);
          const got = await scanGameForBrilliancies('g', positions, side, cheap.evaluate);
          expect(got).toEqual(expected);
          hits += expected.length;
          // Never more than the candidate positions and the ones right after them.
          expect(cheap.calls.length).toBeLessThanOrEqual(brilliancyCandidatePlies(positions, side).length * 2);
        }
      }
    }
    // The seeds produce real Brilliant moves, so the comparison isn't empty-vs-empty.
    expect(hits).toBeGreaterThan(0);
  });

  it('finds the Legal sacrifice with the engine view sync analysis would have', async () => {
    const positions = parseGame(LEGAL);
    const evaluate = async (fen: string): Promise<PositionScore> =>
      fen === positions[8].fen
        ? { scoreCp: 222, bestMove: 'f3e5' }
        : fen === positions[9].fen
          ? { scoreCp: -235, bestMove: 'g4d1' }
          : { scoreCp: 0, bestMove: null };
    const rows = await scanStoredGame({ id: 'g1', pgn: LEGAL, username: 'Me', userColor: null }, evaluate);
    expect(rows).toEqual([expect.objectContaining({ game_id: 'g1', ply: 8, played_san: 'Nxe5', class: 'brilliant', source: 'analysis' })]);
  });

  it('skips the search after the move when the player was already winning', async () => {
    const positions = parseGame(LEGAL);
    const calls: string[] = [];
    await scanGameForBrilliancies('g', positions, 'white', async (fen) => {
      calls.push(fen);
      return { scoreCp: 900, bestMove: null };
    });
    expect(calls).not.toContain(positions[9].fen);
  });

  it('returns null when stopped', async () => {
    const positions = parseGame(LEGAL);
    expect(await scanGameForBrilliancies('g', positions, 'white', async () => ({ scoreCp: 0, bestMove: null }), () => true)).toBeNull();
  });
});

describe('backfillPlayerSide', () => {
  it('matches the username to the headers, else uses the stored colour', () => {
    expect(backfillPlayerSide(OPERA, 'morphy', 'black')).toBe('white');
    expect(backfillPlayerSide(OPERA, 'duke', null)).toBe('black');
    expect(backfillPlayerSide(OPERA, 'someone', 'black')).toBe('black');
    expect(backfillPlayerSide(OPERA, null, null)).toBeNull();
  });
});
