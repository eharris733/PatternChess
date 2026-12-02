// Draws a position as a PNG in the site's look: the classic board colours
// (src/styles/themes.css --board-light / --board-dark), Chessnut pieces
// (board/pieces.ts) and small coordinates in a pixel font of our own. The
// image is 640 px square (80 px squares), shown at 320 px in emails, so it
// stays sharp on high-density screens.

import type { Board } from './fen';
import { PIECE_SIZE, PIECES } from './pieces';
import { encodePng, inflate } from './png';

export const SQUARE = PIECE_SIZE;
export const BOARD_PX = SQUARE * 8;

const LIGHT: RGB = [0xf0, 0xd9, 0xb5];
const DARK: RGB = [0xc0, 0xad, 0x90];
/** --board-last-move: rgba(139, 105, 20, 0.45). */
const HIGHLIGHT: RGB = [139, 105, 20];
const HIGHLIGHT_ALPHA = 0.45;
/** Coordinate ink: a deeper brown on light squares, near-white on dark ones (readable at half size). */
const INK_ON_LIGHT: RGB = [0x8a, 0x73, 0x55];
const INK_ON_DARK: RGB = [0xfa, 0xf3, 0xe6];

type RGB = [number, number, number];

// 5x7 pixel font for the coordinates (drawn at 3x). '#' = ink.
const GLYPHS: Record<string, string[]> = {
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####'],
  b: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'],
  c: ['.....', '.....', '.###.', '#....', '#....', '#....', '.###.'],
  d: ['....#', '....#', '.####', '#...#', '#...#', '#...#', '.####'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.'],
  f: ['..##.', '.#...', '###..', '.#...', '.#...', '.#...', '.#...'],
  g: ['.....', '.####', '#...#', '#...#', '.####', '....#', '.###.'],
  h: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '#...#'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
};
const GLYPH_SCALE = 3;
const GLYPH_W = 5 * GLYPH_SCALE;
const GLYPH_H = 7 * GLYPH_SCALE;
const GLYPH_MARGIN = 3;

let decoded: Promise<Map<string, Uint8Array>> | null = null;

/** The piece bitmaps (RGBA), inflated once per isolate. */
function pieceBitmaps(): Promise<Map<string, Uint8Array>> {
  decoded ??= (async () => {
    const out = new Map<string, Uint8Array>();
    for (const [key, b64] of Object.entries(PIECES)) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      out.set(key, await inflate(bytes));
    }
    return out;
  })();
  return decoded;
}

export interface RenderOptions {
  orientation: 'white' | 'black';
  /** Board indices (a8 = 0) to tint with the last-move colour. */
  highlight?: readonly number[];
}

/** The PNG for `board`. */
export async function renderBoardPng(board: Board, opts: RenderOptions): Promise<Uint8Array> {
  const pieces = await pieceBitmaps();
  const stride = 1 + BOARD_PX * 3;
  const rows = new Uint8Array(BOARD_PX * stride); // filter bytes stay 0
  const flip = opts.orientation === 'black';
  const lit = new Set(opts.highlight ?? []);

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sq = flip ? (7 - row) * 8 + (7 - col) : row * 8 + col;
      // a8 (row 0, col 0 from White's side) is a light square.
      const light = (row + col) % 2 === 0;
      let base: RGB = light ? LIGHT : DARK;
      if (lit.has(sq)) base = blend(base, HIGHLIGHT, HIGHLIGHT_ALPHA);
      const x0 = col * SQUARE;
      const y0 = row * SQUARE;
      // Fill the square.
      for (let y = 0; y < SQUARE; y++) {
        let o = (y0 + y) * stride + 1 + x0 * 3;
        for (let x = 0; x < SQUARE; x++) {
          rows[o++] = base[0];
          rows[o++] = base[1];
          rows[o++] = base[2];
        }
      }
      // The piece, alpha-blended over the square.
      const bitmap = board[sq] ? pieces.get(board[sq]) : undefined;
      if (bitmap) drawPiece(rows, stride, bitmap, x0, y0);
      // Coordinates on top: files on the bottom row (bottom right), ranks on the left column (top left).
      const ink = light ? INK_ON_LIGHT : INK_ON_DARK;
      if (col === 0) {
        const rank = String(flip ? row + 1 : 8 - row);
        drawGlyph(rows, stride, GLYPHS[rank], x0 + GLYPH_MARGIN, y0 + GLYPH_MARGIN, ink);
      }
      if (row === 7) {
        const file = String.fromCharCode(97 + (flip ? 7 - col : col));
        drawGlyph(rows, stride, GLYPHS[file], x0 + SQUARE - GLYPH_MARGIN - GLYPH_W, y0 + SQUARE - GLYPH_MARGIN - GLYPH_H, ink);
      }
    }
  }
  return encodePng(BOARD_PX, BOARD_PX, rows);
}

function blend(under: RGB, over: RGB, a: number): RGB {
  return [0, 1, 2].map((i) => Math.round(over[i] * a + under[i] * (1 - a))) as RGB;
}

function drawGlyph(rows: Uint8Array, stride: number, glyph: string[], x0: number, y0: number, ink: RGB): void {
  for (let gy = 0; gy < 7; gy++) {
    for (let gx = 0; gx < 5; gx++) {
      if (glyph[gy][gx] !== '#') continue;
      for (let dy = 0; dy < GLYPH_SCALE; dy++) {
        let o = (y0 + gy * GLYPH_SCALE + dy) * stride + 1 + (x0 + gx * GLYPH_SCALE) * 3;
        for (let dx = 0; dx < GLYPH_SCALE; dx++) {
          rows[o++] = ink[0];
          rows[o++] = ink[1];
          rows[o++] = ink[2];
        }
      }
    }
  }
}

function drawPiece(rows: Uint8Array, stride: number, rgba: Uint8Array, x0: number, y0: number): void {
  for (let y = 0; y < SQUARE; y++) {
    let o = (y0 + y) * stride + 1 + x0 * 3;
    let p = y * SQUARE * 4;
    for (let x = 0; x < SQUARE; x++, o += 3, p += 4) {
      const a = rgba[p + 3];
      if (a === 0) continue;
      if (a === 255) {
        rows[o] = rgba[p];
        rows[o + 1] = rgba[p + 1];
        rows[o + 2] = rgba[p + 2];
      } else {
        const k = a / 255;
        rows[o] = Math.round(rgba[p] * k + rows[o] * (1 - k));
        rows[o + 1] = Math.round(rgba[p + 1] * k + rows[o + 1] * (1 - k));
        rows[o + 2] = Math.round(rgba[p + 2] * k + rows[o + 2] * (1 - k));
      }
    }
  }
}
