#!/usr/bin/env node
// Builds tests/fixtures/maia-parity.json: lc0's own policy (VerboseMoveStats,
// one node, PolicyTemperature 1) for Maia on a set of positions, keyed by
// lc0's policy index. Vitest checks the web encoder + ONNX against it; the
// iOS app runs lc0 itself. Needs lc0 (`brew install lc0`) and the weights
// (scripts/maia/download.sh).
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

// A Ruy Lopez (30 plies) for positions from the start, both colours.
const GAME = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 c3c4 c7c6 c4b5 a6b5 b1c3 c8b7 c1g5 b5b4 c3b1 h7h6'.split(' ');

/** [net, startFen | null (startpos), moves played from it] */
const CASES = [];
for (const plies of [0, 1, 2, 3, 6, 9, 12, 15, 18, 21, 24, 29]) CASES.push([1500, null, GAME.slice(0, plies)]);
for (const plies of [4, 13]) CASES.push([1100, null, GAME.slice(0, plies)]);
for (const plies of [8, 19]) CASES.push([1900, null, GAME.slice(0, plies)]);
// Castling for both sides available.
CASES.push([1500, 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 4 8', []]);
CASES.push([1500, 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R b KQkq - 4 8', []]);
// Promotions (and underpromotions).
CASES.push([1500, 'r1n1k3/1P6/8/8/8/8/8/4K3 w - - 0 1', []]);
CASES.push([1500, '4k3/8/8/8/8/8/1p6/R1N1K3 b - - 0 1', []]);
// En passant available, set-up position (history filled from the FEN).
CASES.push([1500, 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3', []]);
// A repetition in the history.
CASES.push([1500, null, ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6']]);
// A middlegame FEN with moves after it (history mixes FEN fill and real plies).
CASES.push([1500, 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R2QKB1R w KQ - 2 9', ['c4d5', 'e6d5', 'f1d3']]);
// 50-move counter well above zero.
CASES.push([1500, '8/5k2/3r4/8/3R4/5K2/8/8 w - - 37 80', []]);

function runCase(lc0, net, fen, moves) {
  return new Promise((resolve) => {
    const policy = {};
    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString();
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        const m = /^info string (\S+)\s+\(\s*(\d+)\s*\).*\(P:\s*([\d.]+)%\)/.exec(line);
        if (m && m[1] !== 'node') policy[m[2]] = { move: m[1], p: Number(m[3]) };
        if (line.startsWith('bestmove')) {
          lc0.stdout.off('data', onData);
          resolve({ policy, bestmove: line.split(' ')[1] });
        }
      }
    };
    lc0.stdout.on('data', onData);
    const pos = fen ? `position fen ${fen}` : 'position startpos';
    lc0.stdin.write(`setoption name WeightsFile value ${join(root, `data/maia/weights/maia-${net}.pb.gz`)}\n`);
    lc0.stdin.write('isready\n');
    lc0.stdin.write(`${pos}${moves.length ? ` moves ${moves.join(' ')}` : ''}\ngo nodes 1\n`);
  });
}

const lc0 = spawn('lc0', ['--backend=eigen'], { stdio: ['pipe', 'pipe', 'ignore'] });
lc0.stdin.write('setoption name VerboseMoveStats value true\nsetoption name PolicyTemperature value 1.0\nsetoption name Threads value 1\n');
const out = [];
for (const [net, fen, moves] of CASES) {
  const r = await runCase(lc0, net, fen, moves);
  out.push({ net, startFen: fen, moves, bestmove: r.bestmove, policy: r.policy });
  process.stdout.write('.');
}
lc0.stdin.end('quit\n');
const file = join(root, 'tests/fixtures/maia-parity.json');
writeFileSync(file, JSON.stringify({ generatedBy: 'scripts/maia/make-fixture.mjs', lc0: '0.32.1', cases: out }, null, 1) + '\n');
console.log(`\nwrote ${out.length} cases to ${file}`);
