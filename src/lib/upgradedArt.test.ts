import { describe, expect, it } from 'vitest';
import { ITEMS, MAX_LEVEL, itemById, loadoutFor, lookTier, nextLookLevel, upgradedArt } from './equipment';

describe('upgrades change the look (walkthrough P10)', () => {
  it('keeps levels 1-2, changes at 3 and again at the top level', () => {
    expect([1, 2, 3, 4, 5].map(lookTier)).toEqual([0, 0, 1, 1, 2]);
    const sword = itemById('wooden-sword')!;
    expect(upgradedArt(sword, 2)).toEqual(sword.art);
    expect(upgradedArt(sword, 3).weapon).toMatchObject({ material: 'wood', trim: 'iron' });
    expect(upgradedArt(sword, MAX_LEVEL).weapon).toMatchObject({ material: 'iron', trim: 'gold' });
  });
  it('gives boots plates at the top level', () => {
    expect(upgradedArt(itemById('worn-boots')!, MAX_LEVEL).legs).toMatchObject({ boots: 'iron', plated: true });
  });
  it('never changes an item before it is upgraded, and never fails on any item', () => {
    for (const item of ITEMS) {
      expect(upgradedArt(item, 1)).toBe(item.art);
      expect(() => upgradedArt(item, MAX_LEVEL)).not.toThrow();
    }
  });
  it('names the next level that looks different, and nothing for cloaks or a maxed item', () => {
    expect(nextLookLevel(itemById('cudgel')!, 1)).toBe(3);
    expect(nextLookLevel(itemById('cudgel')!, 3)).toBe(MAX_LEVEL);
    expect(nextLookLevel(itemById('cudgel')!, MAX_LEVEL)).toBeNull();
    expect(nextLookLevel(itemById('hedge-cape')!, 1)).toBeNull();
  });
  it('draws levels only when given them', () => {
    const sword = itemById('wooden-sword')!;
    expect(loadoutFor([sword]).weapon).toEqual(sword.art.weapon);
    expect(loadoutFor([sword], [], { 'wooden-sword': MAX_LEVEL }).weapon?.material).toBe('iron');
  });
});
