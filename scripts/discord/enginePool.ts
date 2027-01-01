// Long-lived native Stockfish processes: starting one costs over a second
// (loading the network), far more than a quick search.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { parseInfo, type Line } from '../social/engine.ts';

const TIMEOUT_MS = 120_000;

class Engine {
  private sf = spawn(process.env.STOCKFISH_PATH ?? 'stockfish', [], { stdio: ['pipe', 'pipe', 'inherit'] });
  private buf = '';
  private best: Record<number, Line> = {};
  private done: ((lines: Line[]) => void) | null = null;
  private fail: ((e: Error) => void) | null = null;

  constructor() {
    const die = (e: Error) => this.fail?.(e);
    this.sf.on('error', die);
    this.sf.on('exit', (code) => die(new Error(`stockfish exited (${code})`)));
    this.sf.stdout.on('data', (chunk: Buffer) => this.read(chunk.toString()));
    this.send('uci', 'setoption name Threads value 1', 'setoption name Hash value 64', 'setoption name MultiPV value 2');
  }

  private send(...lines: string[]) {
    this.sf.stdin.write(lines.map((l) => `${l}\n`).join(''));
  }

  private read(text: string) {
    this.buf += text;
    let nl: number;
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      const info = parseInfo(line);
      if (info) this.best[info.multipv] = info.line;
      if (line.startsWith('bestmove')) this.done?.([this.best[1], this.best[2]].filter(Boolean));
    }
  }

  /** The top two moves for the side to move. */
  search(fen: string, nodes: number): Promise<Line[]> {
    this.best = {};
    return new Promise<Line[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('stockfish timed out')), TIMEOUT_MS);
      this.done = (lines) => (clearTimeout(timer), resolve(lines));
      this.fail = (e) => (clearTimeout(timer), reject(e));
      this.send('ucinewgame', `position fen ${fen}`, `go nodes ${nodes}`);
    });
  }

  close() {
    this.fail = null;
    this.sf.stdin.end('quit\n');
  }
}

/**
 * Top two moves for every position, in input order. Searches a fixed number of
 * nodes on one thread, so a busy computer is slower but gives the same answers.
 * Leaves two cores free.
 */
export async function searchAll(fens: readonly string[], nodes: number): Promise<Line[][]> {
  const engines = Array.from({ length: Math.min(fens.length, Math.max(1, availableParallelism() - 2)) }, () => new Engine());
  const out: Line[][] = [];
  let next = 0;
  try {
    await Promise.all(
      engines.map(async (e) => {
        while (next < fens.length) {
          const i = next++;
          out[i] = await e.search(fens[i], nodes);
        }
      }),
    );
  } finally {
    for (const e of engines) e.close();
  }
  return out;
}
