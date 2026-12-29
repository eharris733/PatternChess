import { describe, expect, it } from 'vitest';
import { ESTATES, KNIGHT_GRID, LAYER_ORDER, itemIconPixels, knightPixels, layerPixels, rankBadgePixels, sprite, spritePixels } from './armoryArt';
import { ITEMS, SLOT_ART, loadoutFor } from './equipment';
import { RANKS } from './ranks';

describe('armoryArt', () => {
  it('rejects a sprite with uneven rows', () => {
    expect(() => sprite('bad', ['...', '..'])).toThrow(/row 1/);
  });

  it('draws every item on the knight inside the 32×32 grid, each one different', () => {
    const looks = new Set<string>();
    for (const item of ITEMS) {
      const runs = knightPixels(loadoutFor([item]));
      for (const r of runs) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(KNIGHT_GRID);
        expect(r.y).toBeLessThan(KNIGHT_GRID);
      }
      looks.add(JSON.stringify(runs));
      expect(itemIconPixels(item.art, SLOT_ART[item.slot]).runs.length, item.id).toBeGreaterThan(0);
    }
    expect(looks.size).toBe(ITEMS.length);
  });

  it('stacks layers into the same picture as the whole knight', () => {
    const l = loadoutFor(ITEMS.filter((i) => ['plumed-helm', 'greatsword', 'tower-shield', 'royal-cloak', 'embers'].includes(i.id)));
    const grid = Array.from({ length: KNIGHT_GRID }, () => Array<string>(KNIGHT_GRID).fill(''));
    for (const layer of LAYER_ORDER) for (const r of layerPixels(l, layer)) for (let x = r.x; x < r.x + r.w; x++) grid[r.y][x] = r.color;
    const whole = Array.from({ length: KNIGHT_GRID }, () => Array<string>(KNIGHT_GRID).fill(''));
    for (const r of knightPixels(l)) for (let x = r.x; x < r.x + r.w; x++) whole[r.y][x] = r.color;
    expect(grid).toEqual(whole);
  });

  it('has a badge for every rank and 16×16 estates', () => {
    RANKS.forEach((_, i) => expect(rankBadgePixels(i + 1).runs.length).toBeGreaterThan(10));
    for (const e of ESTATES) expect(spritePixels(e.sprite, e.palette).size).toBe(16);
  });
});
