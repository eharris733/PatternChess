// Fills the #daily-puzzle queue (D1 discord_puzzles) from the owner's own
// blunders. Needs native Stockfish (brew install stockfish) for the one-answer
// check, so it runs on a computer; the notifier Worker posts one a day.
//
//   npx tsx scripts/discord/queue-puzzles.ts --remote --count 200          # writes
//   npx tsx scripts/discord/queue-puzzles.ts --remote --count 5 --dry    # prints only, may repeat used ones
//
// A puzzle is a position where exactly one move wins (onlyMove
// below) and the player missed it. The engine's move is the
// answer, whatever the app stored. Only the position and moves leave the database: never
// a player's name, a rating or a game link.
import { Chess } from 'chess.js';
import { encodeSharedPuzzle } from '../../src/services/puzzleShareService.ts';
import { d1, sql, type Target } from '../social/cloudflare.ts';
import type { Line } from '../social/engine.ts';
import { candidateScore, MATE_THRESHOLD, pickMotif, trimSolution, type BlunderRow } from '../social/puzzle.ts';
import { nextCandidate, ownerId } from '../social/select.ts';
import { winPercent } from '../../src/chess/winningChances.ts';
import { searchAll } from './enginePool.ts';

const SCREEN_NODES = 300_000;
const CONFIRM_NODES = 1_500_000;
/** The screen only drops clear failures: this many points looser than the real rule. */
const SCREEN_SLACK = 8;
/** The right move must leave the mover at least this likely to win (about +2.3)... */
const MIN_BEST_WIN = 70;
/** ...and every other move must be at least this many winning-chance points worse. */
const MIN_GAP = 25;

const win = (cp: number) => (cp >= MATE_THRESHOLD ? 100 : cp <= -MATE_THRESHOLD ? 0 : winPercent(cp));

const args = process.argv.slice(2);
const target: Target = { remote: args.includes('--remote') };
const dry = args.includes('--dry');
const count = Number(args[args.indexOf('--count') + 1]);
if (!args.includes('--count') || !Number.isInteger(count) || count < 1) throw new Error('--count N is required');

interface Queued {
  row: BlunderRow;
  answer: string;
  solvePath: string;
  motif: string | null;
}

/** "31. Qxf7+ Kh8 32. Qf8#" */
export function numbered(fen: string, ucis: readonly string[]): string {
  const chess = new Chess(fen);
  return ucis
    .map((u, i) => {
      const n = chess.moveNumber();
      const white = chess.turn() === 'w';
      const { san } = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      return white ? `${n}. ${san}` : i === 0 ? `${n}... ${san}` : san;
    })
    .join(' ');
}

const owner = ownerId(target);
const rows = d1(
  `SELECT b.id, b.fen, b.move_number, b.played_move, b.correct_moves, b.eval_before, b.eval_after,
          b.eval_swing, b.side_to_move, b.solution_line, b.motifs, NULL AS user_rating, NULL AS time_category
   FROM blunders b
   WHERE b.user_id = ${sql(owner)} AND b.kind = 'tactic' AND b.retired_at IS NULL
     ${dry ? '' : 'AND b.id NOT IN (SELECT blunder_id FROM discord_puzzles)'}`,
  target,
  'blunders',
) as unknown as BlunderRow[];

/** Past the opening, and the mover was clearly better with the right move. */
const pool = rows
  .filter((r) => r.move_number >= 8 && (r.correct_moves?.[0]?.eval ?? r.eval_before) >= 150)
  .sort((a, b) => candidateScore(b) - candidateScore(a));
console.log(`${rows.length} blunders, ${pool.length} to check`);

/** The engine's answer when exactly one move wins and it isn't what was played, else null. */
function onlyMove(r: BlunderRow, lines: Line[], slack = 0): Line | null {
  const [best, second] = lines;
  if (!best || best.move === r.played_move || win(best.cp) < MIN_BEST_WIN - slack) return null;
  if (!second) return best;
  if (best.cp >= MATE_THRESHOLD && second.cp >= MATE_THRESHOLD) return null; // two mates
  return win(best.cp) - win(second.cp) >= MIN_GAP - slack ? best : null;
}

// A quick screen drops most rows; the full search then decides.
const screened = await searchAll(pool.map((r) => r.fen), SCREEN_NODES);
const shortlist = pool.flatMap((row, i) => {
  const best = onlyMove(row, screened[i], SCREEN_SLACK);
  return best ? [{ row }] : [];
}).slice(0, count * 3);
console.log(`${shortlist.length} passed the quick screen`);
const full = await searchAll(shortlist.map((s) => s.row.fen), CONFIRM_NODES);
const confirmed = shortlist.map(({ row }, i) => onlyMove(row, full[i]));

const picked: Queued[] = shortlist.flatMap(({ row }, i) => {
  const best = confirmed[i];
  if (!best?.pv) return [];
  const solution = trimSolution(row.fen, best.pv);
  if (!solution.length) return [];
  const d = encodeSharedPuzzle({
    fen: row.fen,
    pm: row.played_move,
    cm: [{ m: best.move, e: best.cp }],
    eb: best.cp,
    ea: row.eval_after,
    stm: row.side_to_move,
  });
  return [
    {
      row,
      answer: numbered(row.fen, solution.map((p) => p.uci)),
      solvePath: `/p?d=${d}&utm_source=discord&utm_medium=social&utm_campaign=daily_puzzle`,
      motif: pickMotif(row.motifs),
    },
  ];
});
console.log(`${picked.length} confirmed`);

// Never the same motif two days running, when there's a choice.
const byId = new Map(picked.slice(0, count).map((q) => [q.row.id, q]));
const left = [...byId.values()].map((q) => q.row);
const ordered: Queued[] = [];
while (left.length) ordered.push(byId.get(nextCandidate(left, ordered.at(-1)?.motif ?? null)!.id)!);

if (dry) {
  for (const q of ordered) console.log(`${q.motif}\t${q.row.side_to_move}\t${q.answer}\n  ${q.row.fen}\n  https://patternchess.com${q.solvePath}`);
} else {
  for (let i = 0; i < ordered.length; i += 20) {
    const values = ordered
      .slice(i, i + 20)
      .map((q) => `(${[q.row.id, q.row.fen, q.row.side_to_move, q.answer, q.solvePath, q.motif].map((v) => sql(v)).join(', ')})`);
    d1(`INSERT OR IGNORE INTO discord_puzzles (blunder_id, fen, side, answer, solve_path, motif) VALUES ${values.join(', ')}`, target);
  }
  console.log(`queued ${ordered.length}`);
}
