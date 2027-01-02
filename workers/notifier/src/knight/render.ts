// A player's knight as a PNG: the 32×32 pixel knight in its shown gear, with
// the rank badge in the top corner (clear of shield and sword). Pure TypeScript (Workers have no canvas).

import { KNIGHT_GRID, knightPixels, rankBadgePixels, type Hex, type KnightFace, type Loadout, type PixelRun } from '../../../../src/lib/armoryArt';
import { encodePng } from '../board/png';

const SCALE = 16;
const BADGE_SCALE = 7;
const MARGIN = 16;
export const KNIGHT_PX = KNIGHT_GRID * SCALE;

const rgb = (h: Hex): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export async function renderKnightPng(k: { loadout: Loadout; face: KnightFace; ground: Hex; rank: number }): Promise<Uint8Array> {
  const stride = 1 + KNIGHT_PX * 3;
  const rows = new Uint8Array(KNIGHT_PX * stride); // filter bytes stay 0
  const fill = (x0: number, y0: number, w: number, h: number, color: Hex) => {
    const c = rgb(color);
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) rows.set(c, y * stride + 1 + x * 3);
    }
  };
  const draw = (runs: PixelRun[], x0: number, y0: number, s: number) => {
    for (const r of runs) fill(x0 + r.x * s, y0 + r.y * s, r.w * s, s, r.color);
  };
  fill(0, 0, KNIGHT_PX, KNIGHT_PX, k.ground);
  draw(knightPixels(k.loadout, k.face), 0, 0, SCALE);
  const badge = rankBadgePixels(k.rank);
  draw(badge.runs, MARGIN, MARGIN, BADGE_SCALE);
  return encodePng(KNIGHT_PX, KNIGHT_PX, rows);
}
