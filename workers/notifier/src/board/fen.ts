// Minimal FEN handling for the email board (no chess.js in the Worker: it
// stays small). A board is 64 squares, index 0 = a8 … 63 = h1 (FEN order);
// '' = empty, else the FEN piece letter (uppercase = White).

export type Board = string[];

const PIECE = /^[pnbrqkPNBRQK]$/;

/** The placement field of a FEN as 64 squares, or null when it isn't a valid board. */
export function parsePlacement(placement: string): Board | null {
  const ranks = placement.split('/');
  if (ranks.length !== 8) return null;
  const board: Board = [];
  for (const rank of ranks) {
    let files = 0;
    for (const ch of rank) {
      if (ch >= '1' && ch <= '8') {
        const n = Number(ch);
        for (let i = 0; i < n; i++) board.push('');
        files += n;
      } else if (PIECE.test(ch)) {
        board.push(ch);
        files += 1;
      } else return null;
    }
    if (files !== 8) return null;
  }
  // Exactly one king each keeps garbage out of the image route and the SAN code.
  if (board.filter((p) => p === 'K').length !== 1 || board.filter((p) => p === 'k').length !== 1) return null;
  return board;
}

export interface Position {
  board: Board;
  turn: 'w' | 'b';
  castling: string;
  /** En-passant target square ('e3') or '-'. */
  ep: string;
  fullmove: number;
}

export function parseFen(fen: string): Position | null {
  const [placement, turn, castling = '-', ep = '-', , fullmove = '1'] = fen.trim().split(/\s+/);
  const board = placement ? parsePlacement(placement) : null;
  if (!board || (turn !== 'w' && turn !== 'b')) return null;
  return { board, turn, castling, ep, fullmove: Number(fullmove) || 1 };
}

/** 'e4' → square index (a8 = 0), or -1. */
export function squareIndex(sq: string): number {
  if (!/^[a-h][1-8]$/.test(sq)) return -1;
  const file = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]);
  return (8 - rank) * 8 + file;
}

export function squareName(i: number): string {
  return `${String.fromCharCode(97 + (i % 8))}${8 - Math.floor(i / 8)}`;
}
