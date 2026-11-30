import { describe, expect, it } from 'vitest';
import {
  addMove,
  createTree,
  deleteVariation,
  lineEnd,
  mainNodeId,
  nextNode,
  notationLines,
  pathTo,
  prevNode,
  ROOT_ID,
} from './moveTree';

// The iOS port (ios/PatternChessTests/MoveTreeTests.swift) copies these cases.

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const E4E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const E4E5NF3 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const E4C5 = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const E4C5NF3 = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const D4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1';

function game() {
  return createTree(START, [
    { uci: 'e2e4', san: 'e4', fen: E4 },
    { uci: 'e7e5', san: 'e5', fen: E4E5 },
    { uci: 'g1f3', san: 'Nf3', fen: E4E5NF3 },
  ]);
}

describe('moveTree', () => {
  it('holds the game as its main line', () => {
    const t = game();
    expect(mainNodeId(0)).toBe(ROOT_ID);
    expect(t.nodes[mainNodeId(3)].fen).toBe(E4E5NF3);
    expect(nextNode(t, ROOT_ID)).toBe('m1');
    expect(prevNode(t, 'm2')).toBe('m1');
    expect(prevNode(t, ROOT_ID)).toBeNull();
    expect(lineEnd(t, ROOT_ID)).toBe('m3');
    expect(pathTo(t, 'm3')).toEqual([ROOT_ID, 'm1', 'm2', 'm3']);
  });

  it('branches a side line, reuses a move already there, and follows the line', () => {
    let t = game();
    const same = addMove(t, 'm1', { uci: 'e7e5', san: 'e5', fen: E4E5 });
    expect(same.id).toBe('m2');
    expect(same.tree).toBe(t);
    const c5 = addMove(t, 'm1', { uci: 'c7c5', san: 'c5', fen: E4C5 });
    t = c5.tree;
    expect(c5.id).toBe('v1');
    expect(t.nodes.v1.main).toBe(false);
    expect(t.nodes.v1.ply).toBe(2);
    expect(t.nodes.m1.children).toEqual(['m2', 'v1']);
    const nf3 = addMove(t, 'v1', { uci: 'g1f3', san: 'Nf3', fen: E4C5NF3 });
    t = nf3.tree;
    expect(nextNode(t, 'v1')).toBe('v2');
    expect(lineEnd(t, 'v1')).toBe('v2');
    expect(pathTo(t, 'v2')).toEqual([ROOT_ID, 'm1', 'v1', 'v2']);
    // The game's line is untouched.
    expect(lineEnd(t, ROOT_ID)).toBe('m3');
  });

  it('writes the move list with side lines right after their branch', () => {
    let t = game();
    t = addMove(t, 'm1', { uci: 'c7c5', san: 'c5', fen: E4C5 }).tree;
    t = addMove(t, 'v1', { uci: 'g1f3', san: 'Nf3', fen: E4C5NF3 }).tree;
    t = addMove(t, ROOT_ID, { uci: 'd2d4', san: 'd4', fen: D4 }).tree;
    const lines = notationLines(t);
    expect(lines.map((l) => [l.depth, l.items.map((i) => i.text).join(' ')])).toEqual([
      [0, '1. e4'],
      [1, '1. d4'],
      [0, '1… e5'],
      [1, '1… c5 2. Nf3'],
      [0, '2. Nf3'],
    ]);
    expect(lines[0].items[0].main).toBe(true);
    expect(lines[1].items[0].main).toBe(false);
  });

  it('deletes a side line but never the game', () => {
    let t = game();
    t = addMove(t, 'm1', { uci: 'c7c5', san: 'c5', fen: E4C5 }).tree;
    t = addMove(t, 'v1', { uci: 'g1f3', san: 'Nf3', fen: E4C5NF3 }).tree;
    const kept = deleteVariation(t, 'm2');
    expect(kept.tree).toBe(t);
    const gone = deleteVariation(t, 'v1');
    expect(gone.id).toBe('m1');
    expect(gone.tree.nodes.v1).toBeUndefined();
    expect(gone.tree.nodes.v2).toBeUndefined();
    expect(gone.tree.nodes.m1.children).toEqual(['m2']);
  });
});
