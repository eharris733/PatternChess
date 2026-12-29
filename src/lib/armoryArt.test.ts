import { describe, expect, it } from 'vitest';
import { ARMORY_SETS, ESTATES, KNIGHT_GRID, itemIconPixels, knightPixels, rankBadgePixels, sprite, spritePixels } from './armoryArt';
import { RANKS } from './ranks';

describe('armoryArt', () => {
  it('rejects a sprite with uneven rows', () => {
    expect(() => sprite('bad', ['...', '..'])).toThrow(/row 1/);
  });

  it('draws every set inside the 32×32 grid', () => {
    for (const s of ARMORY_SETS) {
      const runs = knightPixels(s.loadout);
      expect(runs.length).toBeGreaterThan(50);
      for (const r of runs) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(KNIGHT_GRID);
        expect(r.y).toBeLessThan(KNIGHT_GRID);
      }
    }
  });

  it('gives each set a distinct look and climbs in rarity', () => {
    const looks = new Set(ARMORY_SETS.map((s) => JSON.stringify(knightPixels(s.loadout))));
    expect(looks.size).toBe(ARMORY_SETS.length);
    const order = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    const ranks = ARMORY_SETS.map((s) => order.indexOf(s.rarity));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('has a badge for every rank and an icon for every worn slot', () => {
    RANKS.forEach((_, i) => expect(rankBadgePixels(i + 1).runs.length).toBeGreaterThan(10));
    for (const s of ARMORY_SETS)
      for (const slot of ['helm', 'torso', 'weapon', 'shield', 'cloak', 'legs'] as const)
        if (s.loadout[slot]) expect(itemIconPixels(s.loadout, slot).runs.length).toBeGreaterThan(0);
    for (const e of ESTATES) expect(spritePixels(e.sprite, e.palette).size).toBe(16);
  });
});
