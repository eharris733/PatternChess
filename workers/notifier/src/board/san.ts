// UCI → SAN for one move, without chess.js (blunders.played_move is UCI,
// e.g. 'g1f3', 'e7e8q'; emails show SAN, 'Nf3'). Enough of the rules for
// correct notation: disambiguation that respects pins, captures (incl. en
// passant), castling, promotion, check and mate. Returns null for a move that
// isn't legal in the position, so a bad row never reaches an email.

import { parseFen, squareIndex, squareName, type Board, type Position } from './fen';

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

const rc = (i: number): [number, number] => [Math.floor(i / 8), i % 8];
const on = (r: number, f: number) => r >= 0 && r < 8 && f >= 0 && f < 8;
const idx = (r: number, f: number) => r * 8 + f;
const isWhite = (p: string) => p !== '' && p === p.toUpperCase();
const own = (p: string, white: boolean) => p !== '' && isWhite(p) === white;

/** Is square `sq` attacked by the side `byWhite`? */
export function isAttacked(board: Board, sq: number, byWhite: boolean): boolean {
  const [r, f] = rc(sq);
  const P = byWhite ? 'P' : 'p';
  // A white pawn attacks toward rank 8 (lower row index), so it sits one row below.
  const pr = byWhite ? r + 1 : r - 1;
  for (const df of [-1, 1]) if (on(pr, f + df) && board[idx(pr, f + df)] === P) return true;
  const N = byWhite ? 'N' : 'n';
  for (const [dr, df] of KNIGHT) if (on(r + dr, f + df) && board[idx(r + dr, f + df)] === N) return true;
  const K = byWhite ? 'K' : 'k';
  for (const [dr, df] of KING) if (on(r + dr, f + df) && board[idx(r + dr, f + df)] === K) return true;
  const slide = (dirs: number[][], pieces: string) => {
    for (const [dr, df] of dirs) {
      let rr = r + dr;
      let ff = f + df;
      while (on(rr, ff)) {
        const p = board[idx(rr, ff)];
        if (p) {
          if (isWhite(p) === byWhite && pieces.includes(p.toUpperCase())) return true;
          break;
        }
        rr += dr;
        ff += df;
      }
    }
    return false;
  };
  return slide(ROOK_DIRS, 'RQ') || slide(BISHOP_DIRS, 'BQ');
}

interface Move {
  from: number;
  to: number;
  promo?: string;
}

/** Squares a piece on `from` could move to, ignoring checks (no castling). */
function pseudoTargets(pos: Position, from: number): number[] {
  const { board } = pos;
  const p = board[from];
  const white = isWhite(p);
  const [r, f] = rc(from);
  const out: number[] = [];
  const kind = p.toUpperCase();
  if (kind === 'P') {
    const dir = white ? -1 : 1;
    const start = white ? 6 : 1;
    if (on(r + dir, f) && !board[idx(r + dir, f)]) {
      out.push(idx(r + dir, f));
      if (r === start && !board[idx(r + 2 * dir, f)]) out.push(idx(r + 2 * dir, f));
    }
    const ep = squareIndex(pos.ep);
    for (const df of [-1, 1]) {
      if (!on(r + dir, f + df)) continue;
      const t = idx(r + dir, f + df);
      if ((board[t] && !own(board[t], white)) || t === ep) out.push(t);
    }
    return out;
  }
  const jumps = kind === 'N' ? KNIGHT : kind === 'K' ? KING : null;
  if (jumps) {
    for (const [dr, df] of jumps) {
      if (on(r + dr, f + df) && !own(board[idx(r + dr, f + df)], white)) out.push(idx(r + dr, f + df));
    }
    return out;
  }
  const dirs = kind === 'R' ? ROOK_DIRS : kind === 'B' ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
  for (const [dr, df] of dirs) {
    let rr = r + dr;
    let ff = f + df;
    while (on(rr, ff)) {
      const t = board[idx(rr, ff)];
      if (own(t, white)) break;
      out.push(idx(rr, ff));
      if (t) break;
      rr += dr;
      ff += df;
    }
  }
  return out;
}

/** The board after `m` (castling moves the rook, en passant removes the pawn). */
function applyMove(pos: Position, m: Move): Board {
  const b = pos.board.slice();
  const p = b[m.from];
  const kind = p.toUpperCase();
  if (kind === 'P' && m.to === squareIndex(pos.ep) && !b[m.to]) {
    // En passant: the captured pawn sits beside the mover, on the from rank.
    b[Math.floor(m.from / 8) * 8 + (m.to % 8)] = '';
  }
  if (kind === 'K' && Math.abs((m.to % 8) - (m.from % 8)) === 2) {
    const row = Math.floor(m.from / 8);
    const kingside = m.to % 8 === 6;
    const rookFrom = idx(row, kingside ? 7 : 0);
    const rookTo = idx(row, kingside ? 5 : 3);
    b[rookTo] = b[rookFrom];
    b[rookFrom] = '';
  }
  b[m.to] = m.promo ? (isWhite(p) ? m.promo.toUpperCase() : m.promo.toLowerCase()) : p;
  b[m.from] = '';
  return b;
}

function kingSquare(board: Board, white: boolean): number {
  return board.indexOf(white ? 'K' : 'k');
}

function leavesKingSafe(pos: Position, m: Move): boolean {
  const white = isWhite(pos.board[m.from]);
  const after = applyMove(pos, m);
  return !isAttacked(after, kingSquare(after, white), !white);
}

function castlingLegal(pos: Position, from: number, to: number): boolean {
  const white = isWhite(pos.board[from]);
  const row = white ? 7 : 0;
  if (from !== idx(row, 4) || Math.floor(to / 8) !== row) return false;
  const kingside = to % 8 === 6;
  const right = kingside ? (white ? 'K' : 'k') : white ? 'Q' : 'q';
  if (!pos.castling.includes(right)) return false;
  if (pos.board[idx(row, kingside ? 7 : 0)] !== (white ? 'R' : 'r')) return false;
  const between = kingside ? [5, 6] : [1, 2, 3];
  if (between.some((f) => pos.board[idx(row, f)])) return false;
  // The king may not castle out of, through or into check.
  const path = kingside ? [4, 5, 6] : [4, 3, 2];
  return path.every((f) => !isAttacked(pos.board, idx(row, f), !white));
}

/** Does the side to move in `board` have any legal move? (castling can't matter: it never escapes check) */
function hasLegalMove(pos: Position): boolean {
  const white = pos.turn === 'w';
  for (let from = 0; from < 64; from++) {
    if (!own(pos.board[from], white)) continue;
    for (const to of pseudoTargets(pos, from)) if (leavesKingSafe(pos, { from, to, promo: undefined })) return true;
  }
  return false;
}

/** SAN for a UCI move in `fen`, or null when the move isn't legal there. */
export function uciToSan(fen: string, uci: string): string | null {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci.trim().toLowerCase());
  const pos = parseFen(fen);
  if (!m || !pos) return null;
  const from = squareIndex(m[1]);
  const to = squareIndex(m[2]);
  const piece = pos.board[from];
  const white = pos.turn === 'w';
  if (!own(piece, white)) return null;
  const kind = piece.toUpperCase();
  const lastRank = Math.floor(to / 8) === (white ? 0 : 7);
  if (kind === 'P' && lastRank !== !!m[3]) return null;
  const move: Move = { from, to, promo: m[3] };

  let san: string;
  if (kind === 'K' && Math.abs((to % 8) - (from % 8)) === 2) {
    if (!castlingLegal(pos, from, to)) return null;
    san = to % 8 === 6 ? 'O-O' : 'O-O-O';
  } else {
    if (!pseudoTargets(pos, from).includes(to) || !leavesKingSafe(pos, move)) return null;
    const capture = !!pos.board[to] || (kind === 'P' && to === squareIndex(pos.ep));
    if (kind === 'P') {
      san = `${capture ? `${m[1][0]}x` : ''}${m[2]}${m[3] ? `=${m[3].toUpperCase()}` : ''}`;
    } else {
      // Other pieces of the same kind that could also legally go to `to`.
      const rivals: number[] = [];
      for (let i = 0; i < 64; i++) {
        if (i === from || pos.board[i] !== piece) continue;
        if (pseudoTargets(pos, i).includes(to) && leavesKingSafe(pos, { from: i, to })) rivals.push(i);
      }
      let dis = '';
      if (rivals.length) {
        const sameFile = rivals.some((i) => i % 8 === from % 8);
        const sameRank = rivals.some((i) => Math.floor(i / 8) === Math.floor(from / 8));
        dis = !sameFile ? m[1][0] : !sameRank ? m[1][1] : m[1];
      }
      san = `${kind}${dis}${capture ? 'x' : ''}${m[2]}`;
    }
  }

  // A double push leaves an en-passant square: capturing a checking pawn that way is a way out of check.
  const ep = kind === 'P' && Math.abs(to - from) === 16 ? squareName((from + to) / 2) : '-';
  const after: Position = { ...pos, board: applyMove(pos, move), turn: white ? 'b' : 'w', ep };
  if (isAttacked(after.board, kingSquare(after.board, !white), white)) san += hasLegalMove(after) ? '+' : '#';
  return san;
}
