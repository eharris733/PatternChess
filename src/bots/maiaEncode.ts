/**
 * lc0's classical 112-plane input (`EncodePositionForNN`, INPUT_CLASSICAL_112_PLANE,
 * with lc0's default HistoryFill = fen_only), so Maia sees exactly what it saw
 * in training. Pure; the iOS side feeds the same history to lc0 itself.
 *
 * Layout: 8 history boards × 13 planes (our P N B R Q K, their P N B R Q K,
 * repetition), then 104–107 castling (we O-O-O, we O-O, they O-O-O, they O-O),
 * 108 black to move, 109 the 50-move counter (raw plies), 110 zeros, 111 ones.
 * Every board is seen from the side to move now: Black's view is mirrored by
 * rank. Square index = rank * 8 + file in that frame, a plane being 64 floats.
 */

export const INPUT_PLANES = 112;
const HISTORY = 8;
const PLANES_PER_BOARD = 13;
const AUX = HISTORY * PLANES_PER_BOARD; // 104

const START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

interface ParsedFen {
  /** board[rank][file], rank 0 = rank 1. '' = empty. */
  board: string[][];
  white: boolean;
  castling: string;
  ep: string;
  halfmove: number;
  key: string;
}

function parseFen(fen: string): ParsedFen {
  const [placement, side = 'w', castling = '-', ep = '-', half = '0'] = fen.trim().split(/\s+/);
  const board: string[][] = Array.from({ length: 8 }, () => Array(8).fill(''));
  placement.split('/').forEach((row, i) => {
    const rank = 7 - i;
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else board[rank][file++] = ch;
    }
  });
  return {
    board,
    white: side === 'w',
    castling,
    ep,
    halfmove: Number(half) || 0,
    // What makes two positions "the same" for the repetition plane.
    key: `${placement} ${side} ${castling} ${ep}`,
  };
}

/** An en-passant square means the last move was a double push: put the pawn back (lc0 does this for the fill copies). */
function undoDoublePush(p: ParsedFen): ParsedFen {
  if (p.ep === '-') return p;
  const file = p.ep.charCodeAt(0) - 97;
  const epRank = Number(p.ep[1]) - 1;
  const board = p.board.map((r) => [...r]);
  if (epRank === 2) {
    // White pushed: pawn on rank 4 came from rank 2.
    board[3][file] = '';
    board[1][file] = 'P';
  } else if (epRank === 5) {
    board[4][file] = '';
    board[6][file] = 'p';
  }
  return { ...p, board };
}

const PIECE_PLANE: Record<string, number> = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };

/**
 * Encode the position at the end of `history` (FENs from the game's first
 * position to now, oldest first) as a [112 × 64] Float32Array.
 */
export function encodeHistory(history: readonly string[]): Float32Array {
  if (history.length === 0) throw new Error('empty history');
  const out = new Float32Array(INPUT_PLANES * 64);
  const parsed = history.map(parseFen);
  const current = parsed[parsed.length - 1];
  const usWhite = current.white;
  const sqIndex = (rank: number, file: number) => (usWhite ? rank : 7 - rank) * 8 + file;
  const fill = (plane: number, value: number) => out.fill(value, plane * 64, plane * 64 + 64);

  // Repetitions: how many times each position occurred earlier in the game.
  const seen = new Map<string, number>();
  const reps = parsed.map((p) => {
    const n = seen.get(p.key) ?? 0;
    seen.set(p.key, n + 1);
    return n;
  });
  const firstIsStart = parsed[0].key.startsWith(START_PLACEMENT) && parsed[0].white && parsed[0].castling === 'KQkq';

  for (let i = 0; i < HISTORY; i++) {
    const idx = parsed.length - 1 - i;
    let pos: ParsedFen;
    let rep: number;
    if (idx >= 0) {
      pos = parsed[idx];
      rep = reps[idx];
    } else {
      // fen_only: before a game that began at the standard start there's
      // nothing (planes stay zero); before a set-up position, repeat it.
      if (firstIsStart) break;
      pos = undoDoublePush(parsed[0]);
      rep = reps[0];
    }
    const base = i * PLANES_PER_BOARD;
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const pc = pos.board[rank][file];
        if (!pc) continue;
        const white = pc === pc.toUpperCase();
        const ours = white === usWhite;
        const plane = base + (ours ? 0 : 6) + PIECE_PLANE[pc.toLowerCase()];
        out[plane * 64 + sqIndex(rank, file)] = 1;
      }
    }
    if (rep >= 1) fill(base + 12, 1);
  }

  const c = current.castling;
  const [weQ, weK, theyQ, theyK] = usWhite ? ['Q', 'K', 'q', 'k'] : ['q', 'k', 'Q', 'K'];
  if (c.includes(weQ)) fill(AUX + 0, 1);
  if (c.includes(weK)) fill(AUX + 1, 1);
  if (c.includes(theyQ)) fill(AUX + 2, 1);
  if (c.includes(theyK)) fill(AUX + 3, 1);
  if (!usWhite) fill(AUX + 4, 1);
  fill(AUX + 5, current.halfmove);
  fill(AUX + 7, 1);
  return out;
}
