// Board image URLs: the Worker serves a PNG of a position at
//   `${emailBase}/board/v1/<sig>/<ranks>-<w|b>[-<uci>].png`
// <ranks> is the FEN placement with '-' for '/', <w|b> the orientation (the
// side at the bottom), <uci> an optional move to highlight (from + to). Only
// the board is in the URL: no side to move, castling or clocks, and nothing
// about the player, so equal boards share one cached image. <sig> signs the
// rest (HMAC-SHA256 with the board secret, links.ts boardSecret, cut to 9
// bytes = 12 base64url characters), so only boards our emails link can be
// drawn: nobody can make the Worker render endless made-up positions. Still
// deterministic (same board, same URL, one cached image), ~90 characters.
// Bump `v1` when the drawing changes: images are cached as immutable.
//
//   boardImageUrl('https://email.patternchess.com', fen, { orientation: 'black' }, secret)
//   → https://email.patternchess.com/board/v1/<12 chars>/r1bqkb1r-pppp1ppp-2n2n2-4p2Q-2B1P3-8-PPPP1PPP-RNB1K1NR-b.png

import { base64url, hmacSha256 } from '../hash';
import { parsePlacement, squareIndex, type Board } from './fen';

export const BOARD_URL_VERSION = 'v1';

export interface BoardImageOptions {
  orientation: 'white' | 'black';
  /** Highlight a move's squares, UCI (e.g. 'e2e4'), optional. */
  lastMove?: string | null;
}

/** The signature of a board name (`<ranks>-<w|b>[-<uci>]`) under this URL version. */
export function signBoard(secret: string, name: string): string {
  return base64url(hmacSha256(secret, `${BOARD_URL_VERSION}|${name}`).subarray(0, 9));
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Absolute, signed URL of the PNG for `fen` (a full FEN or just its placement field). */
export function boardImageUrl(emailBase: string, fen: string, opts: BoardImageOptions, secret: string): string {
  const placement = fen.trim().split(/\s+/)[0];
  const move = opts.lastMove && /^[a-h][1-8][a-h][1-8]/.test(opts.lastMove) ? `-${opts.lastMove.slice(0, 4)}` : '';
  const name = `${placement.replace(/\//g, '-')}-${opts.orientation === 'black' ? 'b' : 'w'}${move}`;
  return `${emailBase.replace(/\/$/, '')}/board/${BOARD_URL_VERSION}/${signBoard(secret, name)}/${name}.png`;
}

export interface DecodedBoard {
  board: Board;
  orientation: 'white' | 'black';
  /** Board indices to highlight. */
  highlight: number[];
}

/**
 * The inverse of boardImageUrl's path (`/board/v1/<sig>/….png`); null for
 * anything else, including a missing or wrong signature (checked first).
 */
export function decodeBoardPath(pathname: string, secret: string): DecodedBoard | null {
  const m = /^\/board\/v1\/([A-Za-z0-9_-]{12})\/(([1-8pnbrqkPNBRQK-]{15,90})-([wb])(?:-([a-h][1-8][a-h][1-8]))?)\.png$/.exec(pathname);
  if (!m) return null;
  const [, sig, name, ranks, side, move] = m;
  if (!sameString(signBoard(secret, name), sig)) return null;
  const board = parsePlacement(ranks.replace(/-/g, '/'));
  if (!board) return null;
  return {
    board,
    orientation: side === 'b' ? 'black' : 'white',
    highlight: move ? [squareIndex(move.slice(0, 2)), squareIndex(move.slice(2, 4))] : [],
  };
}
