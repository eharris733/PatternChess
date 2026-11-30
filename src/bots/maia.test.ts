import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import * as ort from 'onnxruntime-web';
import { encodeHistory, INPUT_PLANES } from './maiaEncode';
import { legalMovesFor } from './legalMoves';
import {
  botPolicy,
  legalPolicy,
  policyIndex,
  POLICY_MOVES,
  POLICY_SIZE,
  rollSlip,
  sampleMove,
  slipPolicy,
  styledPolicy,
} from './maiaPolicy';
import { BOTS } from './roster';

// tests/fixtures/maia-parity.json is lc0's own policy for Maia (VerboseMoveStats,
// one node); the web's encoder + ONNX must reproduce it. Regenerate with
// scripts/maia/make-fixture.mjs.
interface FixtureCase {
  net: number;
  startFen: string | null;
  moves: string[];
  bestmove: string;
  policy: Record<string, { move: string; p: number }>;
}
const root = join(__dirname, '../..');
const fixture = JSON.parse(readFileSync(join(root, 'tests/fixtures/maia-parity.json'), 'utf8')) as { cases: FixtureCase[] };

function replay(c: FixtureCase): { chess: Chess; history: string[] } {
  const chess = c.startFen ? new Chess(c.startFen) : new Chess();
  const history = [chess.fen()];
  for (const uci of c.moves) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    history.push(chess.fen());
  }
  return { chess, history };
}

describe('policy table', () => {
  it('matches lc0: 1858 moves, ordinary moves by from/to square, underpromotions last', () => {
    expect(POLICY_SIZE).toBe(1858);
    expect(policyIndex('g1f3', false)).toBe(159);
    expect(policyIndex('e7e5', true)).toBe(policyIndex('e2e4', false));
    expect(POLICY_MOVES[1798]).toBe('b7a8q');
    // Knight promotion = the plain move; castling = king takes rook.
    expect(policyIndex('b7b8n', false)).toBe(1428);
    expect(policyIndex('e8g8', true, true)).toBe(103);
  });

  it('indexes every move the fixture lists the same way lc0 does', () => {
    for (const c of fixture.cases) {
      const { chess } = replay(c);
      const black = chess.turn() === 'b';
      const ours = new Set(legalMovesFor(chess).map((m) => policyIndex(m.uci, black, m.castle)));
      expect(new Set(Object.keys(c.policy).map(Number))).toEqual(ours);
    }
  });
});

const modelsPresent = [1100, 1500, 1900].every((n) => existsSync(join(root, `public/maia/maia-${n}.onnx`)));

describe.skipIf(!modelsPresent)('encoder + ONNX vs lc0', () => {
  ort.env.wasm.numThreads = 1;
  const sessions = new Map<number, Promise<ort.InferenceSession>>();
  const session = (net: number) => {
    if (!sessions.has(net)) {
      sessions.set(net, ort.InferenceSession.create(readFileSync(join(root, `public/maia/maia-${net}.onnx`))));
    }
    return sessions.get(net)!;
  };

  it.each(fixture.cases.map((c, i) => [i, c] as const))('case %i reproduces lc0\'s policy', async (_i, c) => {
    const { chess, history } = replay(c);
    const planes = encodeHistory(history);
    const s = await session(c.net);
    const out = await s.run({ '/input/planes': new ort.Tensor('float32', planes, [1, INPUT_PLANES, 8, 8]) });
    const logits = out['/output/policy'].data as Float32Array;
    const black = chess.turn() === 'b';
    const moves = legalMovesFor(chess);
    const policy = legalPolicy(logits, moves, black);
    let maxDiff = 0;
    for (const m of moves) {
      const want = c.policy[String(policyIndex(m.uci, black, m.castle))].p;
      maxDiff = Math.max(maxDiff, Math.abs((policy.get(m.uci) ?? 0) * 100 - want));
    }
    // lc0 prints two decimals; the rest is float noise between backends.
    expect(maxDiff).toBeLessThan(0.3);
  }, 30_000);
});

describe('bot styles', () => {
  const moves = [
    { uci: 'g1f3', castle: false, piece: 'n', capture: false, check: false },
    { uci: 'e2e4', castle: false, piece: 'p', capture: false, check: false },
    { uci: 'h2h4', castle: false, piece: 'p', capture: false, check: false },
  ];
  const policy = new Map([
    ['g1f3', 0.6],
    ['e2e4', 0.398],
    ['h2h4', 0.002],
  ]);

  it('reweights by piece and drops moves under 0.5%', () => {
    const d = styledPolicy(policy, moves, { sharpness: 1, piece: { p: 2 } });
    expect(d.has('h2h4')).toBe(false);
    expect(d.get('e2e4')!).toBeGreaterThan(d.get('g1f3')!);
    const sum = [...d.values()].reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 6);
  });

  it('samples by cumulative probability', () => {
    const d = new Map([
      ['a', 0.25],
      ['b', 0.75],
    ]);
    expect(sampleMove(d, 0.1)).toBe('a');
    expect(sampleMove(d, 0.5)).toBe('b');
    expect(sampleMove(d, 0.9999)).toBe('b');
  });

  it('sharpness above 1 leans toward the favourite, below 1 flattens', () => {
    const sharp = styledPolicy(policy, moves, { sharpness: 1.6 });
    const flat = styledPolicy(policy, moves, { sharpness: 0.55 });
    expect(sharp.get('g1f3')!).toBeGreaterThan(0.6);
    expect(flat.get('g1f3')!).toBeLessThan(0.6);
    // A flattened style keeps moves the plain odds would drop.
    expect(flat.has('h2h4')).toBe(true);
  });

  it('a slip skips the net\'s top two moves and keeps the personality', () => {
    const five = [
      ...moves,
      { uci: 'a2a3', castle: false, piece: 'p', capture: false, check: false },
      { uci: 'b1c3', castle: false, piece: 'n', capture: false, check: false },
    ];
    const odds = new Map([...policy, ['a2a3', 0.001], ['b1c3', 0.001]]);
    const d = slipPolicy(odds, five, { sharpness: 1, piece: { p: 2 } });
    expect([...d.keys()].sort()).toEqual(['a2a3', 'b1c3', 'h2h4']);
    expect(d.get('h2h4')).toBeCloseTo(0.4, 6);
    expect(d.get('b1c3')).toBeCloseTo(0.2, 6);
    expect([...d.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    // Too few moves to slip: the ordinary odds.
    expect(slipPolicy(policy, moves.slice(0, 2), { sharpness: 1 })).toEqual(styledPolicy(policy, moves.slice(0, 2), { sharpness: 1 }));
    expect(botPolicy(odds, five, { sharpness: 1 }, { slip: true })).toEqual(slipPolicy(odds, five, { sharpness: 1 }));
    expect(botPolicy(odds, five, { sharpness: 1 })).toEqual(styledPolicy(odds, five, { sharpness: 1 }));
  });

  it('rolls a slip only for styles with a blunder rate', () => {
    expect(rollSlip({ sharpness: 1 }, 0)).toBe(false);
    expect(rollSlip({ sharpness: 1, blunderRate: 0.15 }, 0.1)).toBe(true);
    expect(rollSlip({ sharpness: 1, blunderRate: 0.15 }, 0.2)).toBe(false);
  });
});

describe('roster', () => {
  it('spreads the eight villains from 600 to 2000 on the nets we ship', () => {
    expect(BOTS.map((b) => b.elo)).toEqual([600, 800, 1000, 1200, 1400, 1600, 1800, 2000]);
    for (const b of BOTS) expect(existsSync(join(root, `public/maia/maia-${b.net}.onnx`))).toBe(true);
    // Below the weakest net: the 1100 net, flattened, with slips (weaker = more).
    const weak = BOTS.filter((b) => b.elo < 1100);
    expect(weak.every((b) => b.net === 1100 && b.style.sharpness < 1 && (b.style.blunderRate ?? 0) > 0)).toBe(true);
    for (let i = 1; i < weak.length; i++) expect(weak[i].style.blunderRate!).toBeLessThan(weak[i - 1].style.blunderRate!);
    // Above the strongest net: the 1900 net, sharpened toward its favourite.
    const boss = BOTS[BOTS.length - 1];
    expect(boss.net).toBe(1900);
    expect(boss.style.sharpness).toBeGreaterThan(1);
  });
});

