import type { DrawShape } from 'chessground/draw';

/**
 * Whether the arrows on screen are exactly `want` (ChessgroundReact's
 * `healShapes`). Each brushed shape is one `<g cgHash>` in the shapes
 * layer, and its hash carries `orig,dest,brush` (labels and custom SVGs draw
 * in another layer, piece auto-shapes on the pieces).
 */
export function shapesInSync(want: DrawShape[], drawnHashes: string[]): boolean {
  const tokens = [...new Set(want.filter((s) => s.brush && !s.piece).map((s) => [s.orig, s.dest, s.brush].filter(Boolean).join(',')))];
  if (tokens.length !== drawnHashes.length) return false;
  return tokens.every((t) => drawnHashes.some((h) => `,${h},`.includes(`,${t},`)));
}
