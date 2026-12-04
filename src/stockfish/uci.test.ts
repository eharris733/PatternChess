import { describe, expect, it } from 'vitest';
import { parseDepth, parseEvalCp, parseInfoLine, parseMultiPv, parsePrincipalVariation } from './uci';

const SEARCH_OUTPUT = [
  'info depth 10 seldepth 14 multipv 1 score cp 31 nodes 51234 nps 812000 pv e2e4 e7e5 g1f3',
  'info depth 11 currmove d2d4 currmovenumber 2',
  'info depth 12 seldepth 18 multipv 1 score cp 34 nodes 130111 nps 815000 pv e2e4 e7e5 g1f3 b8c6',
  'bestmove e2e4 ponder e7e5',
].join('\n');

describe('parseEvalCp', () => {
  it('returns the last score', () => {
    expect(parseEvalCp(SEARCH_OUTPUT)).toBe(34);
  });

  it('prefers the last exact score over a trailing bound line', () => {
    const out = [
      'info depth 24 seldepth 30 score cp 420 pv e2e4',
      'info depth 25 seldepth 31 score cp 600 lowerbound pv e2e4',
      'bestmove e2e4',
    ].join('\n');
    expect(parseEvalCp(out)).toBe(420);
  });

  it('falls back to a bound score when no exact score exists', () => {
    expect(parseEvalCp('info depth 5 score cp -80 upperbound pv a2a3\nbestmove a2a3')).toBe(-80);
  });

  it('maps mate scores', () => {
    expect(parseEvalCp('info depth 9 score mate 3 pv h5f7\nbestmove h5f7')).toBe(9997);
    expect(parseEvalCp('info depth 9 score mate -2 pv a2a3\nbestmove a2a3')).toBe(-9998);
  });
});

describe('parseDepth', () => {
  it('returns the deepest completed iteration', () => {
    expect(parseDepth(SEARCH_OUTPUT)).toBe(12);
  });

  it('ignores currmove progress lines that carry no score', () => {
    const out = [
      'info depth 12 seldepth 18 score cp 34 pv e2e4',
      'info depth 13 currmove d2d4 currmovenumber 2',
      'bestmove e2e4',
    ].join('\n');
    expect(parseDepth(out)).toBe(12);
  });

  it('does not confuse seldepth for depth', () => {
    // Reversed field order would only match via a bug in the word boundary.
    const out = 'info depth 8 seldepth 30 score cp 10 pv a2a4\nbestmove a2a4';
    expect(parseDepth(out)).toBe(8);
  });

  it('parses mate-score lines', () => {
    const out = 'info depth 21 seldepth 25 score mate 3 pv d8h4\nbestmove d8h4';
    expect(parseDepth(out)).toBe(21);
  });

  it('returns null when the engine reported no scored line', () => {
    expect(parseDepth('bestmove (none)')).toBeNull();
    expect(parseDepth('')).toBeNull();
  });
});

describe('parsePrincipalVariation', () => {
  it('caps at maxMoves and reads the deepest info line', () => {
    expect(parsePrincipalVariation(SEARCH_OUTPUT, 2)).toEqual(['e2e4', 'e7e5']);
    expect(parsePrincipalVariation(SEARCH_OUTPUT, 10)).toEqual([
      'e2e4',
      'e7e5',
      'g1f3',
      'b8c6',
    ]);
  });
});

describe('parseInfoLine', () => {
  it('parses depth and cp from a scored line', () => {
    expect(parseInfoLine('info depth 18 seldepth 25 multipv 1 score cp -1043 nodes 1 nps 1 pv a1a2')).toEqual({
      depth: 18,
      cp: -1043,
      bound: false,
    });
  });

  it('maps mate scores like parseEvalCp', () => {
    expect(parseInfoLine('info depth 20 score mate 3 pv a1a8')?.cp).toBe(9997);
    expect(parseInfoLine('info depth 20 score mate -2 pv a1a8')?.cp).toBe(-9998);
  });

  it('flags fail-high/low iterations', () => {
    expect(parseInfoLine('info depth 22 score cp 1200 lowerbound nodes 5 pv a1a2')?.bound).toBe(true);
    expect(parseInfoLine('info depth 22 score cp -1200 upperbound nodes 5 pv a1a2')?.bound).toBe(true);
  });

  it('returns null for unscored and non-info lines', () => {
    expect(parseInfoLine('info depth 13 currmove d2d4 currmovenumber 2')).toBeNull();
    expect(parseInfoLine('info string NNUE evaluation using nn.nnue')).toBeNull();
    expect(parseInfoLine('bestmove e2e4 ponder e7e5')).toBeNull();
  });
});

describe('parseMultiPv', () => {
  it('keeps each rank’s deepest settled line', () => {
    const out = [
      'info depth 10 seldepth 12 multipv 1 score cp 40 nodes 1 pv e2e4 e7e5',
      'info depth 10 seldepth 12 multipv 2 score cp 30 nodes 1 pv d2d4 d7d5',
      'info depth 11 seldepth 13 multipv 1 score cp 45 nodes 1 pv e2e4 c7c5',
      'info depth 11 seldepth 13 multipv 2 score cp 25 lowerbound nodes 1 pv g1f3',
      'info depth 11 seldepth 13 multipv 3 score mate 3 nodes 1 pv h2h4',
      'bestmove e2e4',
    ].join('\n');
    expect(parseMultiPv(out)).toEqual([
      { rank: 1, move: 'e2e4', cp: 45, depth: 11 },
      { rank: 2, move: 'd2d4', cp: 30, depth: 10 },
      { rank: 3, move: 'h2h4', cp: 9997, depth: 11 },
    ]);
  });
});
