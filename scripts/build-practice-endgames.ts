// Builds src/generated/practiceEndgames.json: the "Practice" section of
// /endgames. Run by hand, never in `build`:
//
//   curl -s -r 0-45000000 https://database.lichess.org/lichess_db_puzzle.csv.zst | zstd -dc > /tmp/puzzles.csv
//   npm run endgames:gen -- /tmp/puzzles.csv
//
// Two sources: a short hand-picked set (the endings every book teaches) and
// Lichess's puzzle database (CC0, https://database.lichess.org/#puzzles).
// Every position is checked with native Stockfish (`brew install stockfish`):
// a win must be worth over +3 for the player, a hold must be level.
import { spawn } from 'node:child_process';
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import { classifyEndgameType, type EndgameType } from '../src/chess/endgameType.ts';

interface Position {
  id: string;
  fen: string;
  color: 'white' | 'black';
  target: 'win' | 'draw';
  type: EndgameType;
  /** i18n key suffix (`eg.practice.<name>`) for a hand-picked one. */
  name?: string;
}

const HAND_PICKED: { id: string; fen: string; target: 'win' | 'draw' }[] = [
  { id: 'lucena', fen: '1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1', target: 'win' },
  { id: 'philidor', fen: '4k3/R7/7r/3KP3/8/8/8/8 b - - 0 1', target: 'draw' },
  { id: 'kingInFront', fen: '4k3/8/8/4K3/4P3/8/8/8 b - - 0 1', target: 'draw' },
  { id: 'kingLeads', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', target: 'win' },
  { id: 'queenVsPawn', fen: '8/8/8/8/3Q4/6K1/3pk3/8 w - - 0 1', target: 'win' },
  { id: 'outsidePawn', fen: '8/5pp1/4k2p/8/P7/4K2P/5PP1/8 w - - 0 1', target: 'win' },
  { id: 'vancura', fen: 'R7/6k1/P4r2/8/4K3/8/8/8 b - - 0 1', target: 'draw' },
  { id: 'backRank', fen: '1k4r1/7R/1K6/1P6/8/8/8/8 b - - 0 1', target: 'draw' },
  { id: 'cornerKing', fen: '1k6/8/1K6/P7/8/8/8/8 b - - 0 1', target: 'draw' },
  { id: 'wrongBishop', fen: '2k5/8/8/P7/2K5/8/5B2/8 b - - 0 1', target: 'draw' },
  { id: 'oppositeBishops', fen: '4k3/8/8/1b1KP3/3B4/8/8/8 b - - 0 1', target: 'draw' },
  { id: 'rookVsBishop', fen: 'k7/8/1K6/8/8/8/1b6/7R b - - 0 1', target: 'draw' },
  { id: 'queenMate', fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1', target: 'win' },
  { id: 'rookMate', fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1', target: 'win' },
  { id: 'twoBishops', fen: '8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1', target: 'win' },
];

/**
 * How many puzzle positions each type gets, spread over the rating range.
 * Wins only: the database's level puzzles are tactics that win material back,
 * not endings to hold, so every hold is hand-picked.
 */
const PER_TYPE: Partial<Record<EndgameType, number>> = { pawn: 7, rook: 7, minor: 6, queen: 6, 'rook-minor': 6 };
const MIN_WIN_CP = 300;
const MAX_HOLD_CP = 60;

// --- engine ----------------------------------------------------------------
const sf = spawn('stockfish', [], { stdio: ['pipe', 'pipe', 'ignore'] });
const lines = createInterface({ input: sf.stdout });
let onLine: ((l: string) => void) | null = null;
lines.on('line', (l) => onLine?.(l));
const send = (s: string) => sf.stdin.write(`${s}\n`);
send('setoption name Threads value 4');
send('setoption name Hash value 256');

/** Score in cp for the side to move; mates read as ±(10000 − n). */
function evaluate(fen: string, movetime: number): Promise<{ cp: number; mate: number | null }> {
  return new Promise((resolve) => {
    let last = { cp: 0, mate: null as number | null };
    onLine = (l) => {
      const m = /score (cp|mate) (-?\d+)(?! (?:lower|upper)bound)/.exec(l);
      if (m) last = m[1] === 'cp' ? { cp: Number(m[2]), mate: null } : { cp: Math.sign(Number(m[2])) * (10000 - Math.abs(Number(m[2]))), mate: Number(m[2]) };
      if (l.startsWith('bestmove')) resolve(last);
    };
    send('ucinewgame');
    send(`position fen ${fen}`);
    send(`go movetime ${movetime}`);
  });
}

const pieces = (fen: string) => fen.split(' ')[0].replace(/[^a-zA-Z]/g, '');
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function material(fen: string): number {
  let n = 0;
  for (const c of pieces(fen)) n += (c === c.toUpperCase() ? 1 : -1) * VALUE[c.toLowerCase()];
  return n * (fen.split(' ')[1] === 'w' ? 1 : -1);
}
const colorOf = (fen: string) => (fen.split(' ')[1] === 'w' ? 'white' : 'black') as 'white' | 'black';

const out: Position[] = [];
for (const p of HAND_PICKED) {
  const { cp, mate } = await evaluate(p.fen, 15000);
  const ok = p.target === 'win' ? cp >= MIN_WIN_CP : Math.abs(cp) <= MAX_HOLD_CP;
  console.log(`${ok ? 'ok  ' : 'SKIP'} ${p.id} ${p.target} ${mate != null ? `mate ${mate}` : cp}`);
  if (ok) out.push({ ...p, color: colorOf(p.fen), type: classifyEndgameType(p.fen), name: p.id });
}

interface Candidate extends Position { rating: number }
const pool: Candidate[] = [];
for await (const line of createInterface({ input: createReadStream(process.argv[2]) })) {
  const [id, fen, moves, rating, rd, popularity, plays, themes] = line.split(',');
  if (!themes || !/\bendgame\b/.test(themes) || /mate/i.test(themes)) continue;
  if (Number(rd) > 80 || Number(popularity) < 93 || Number(plays) < 3000) continue;
  if (Number(rating) < 900 || Number(rating) > 2100) continue;
  const n = pieces(fen).length;
  if (n < 4 || n > 12) continue;
  if (!/\b(crushing|advantage)\b/.test(themes)) continue;
  const chess = new Chess(fen);
  const first = moves.split(' ')[0];
  try {
    chess.move({ from: first.slice(0, 2), to: first.slice(2, 4), promotion: first[4] });
  } catch {
    continue;
  }
  const start = chess.fen();
  // A win the player still has to play: never a huge material lead at the start.
  if (material(start) > 3) continue;
  if (chess.isCheck()) continue;
  const type = classifyEndgameType(start);
  if (!PER_TYPE[type]) continue;
  pool.push({ id, fen: start, color: colorOf(start), target: 'win', type, rating: Number(rating) });
}
console.log('candidates', pool.length);

for (const [type, need] of Object.entries(PER_TYPE) as [EndgameType, number][]) {
  const list = pool.filter((c) => c.type === type).sort((a, z) => a.rating - z.rating || a.id.localeCompare(z.id));
  let got = 0;
  // One pick per equal slice of the list, easiest first.
  for (let i = 0; i < need; i++) {
    const slice = list.slice(Math.floor((i * list.length) / need), Math.floor(((i + 1) * list.length) / need));
    for (const { rating, ...position } of slice.slice(0, 25)) {
      const { cp, mate } = await evaluate(position.fen, 2500);
      if (cp < MIN_WIN_CP || (mate != null && mate <= 5)) continue;
      out.push(position);
      got++;
      console.log(`ok   ${type} ${position.id} ${rating} ${mate != null ? `mate ${mate}` : cp}`);
      break;
    }
  }
  if (got < need) console.log(`     ${type}: ${got}/${need} (pool ${list.length})`);
}
send('quit');
writeFileSync(new URL('../src/generated/practiceEndgames.json', import.meta.url), `[\n${out.map((p) => `  ${JSON.stringify(p)}`).join(',\n')}\n]\n`);
console.log('wrote', out.length);
