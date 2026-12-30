import { describe, expect, it } from 'vitest';
import { FLAIR_PRICES, LEGACY_UNLOCKS, PIECE_SET_PRICES, THEME_PRICES, cosmeticPrice, legacyOwned, shopItems, shopStatus } from './cosmeticShop';
import { BOARD_THEMES, LEGACY_BOARD_THEMES } from './themeIds';
import { PIECE_SETS } from './pieceSets';
import { FLAIRS } from './flair';
import { ACHIEVEMENTS, ACHIEVEMENT_GOLD_TIERS, ACHIEVEMENT_TIER, SERVER_VERIFIED_METRICS, UNVERIFIED_ACHIEVEMENT_GOLD, achievementGold } from './achievements';
import { REWARDS, isStoryItem } from './rewards';

describe('cosmetics shop prices', () => {
  it('keeps the original themes and the classic pieces free', () => {
    for (const t of LEGACY_BOARD_THEMES) expect(cosmeticPrice('theme', t)).toBeNull();
    expect(cosmeticPrice('pieceSet', 'cburnett')).toBeNull();
  });

  it('prices only real items, and never a story or Baron item', () => {
    for (const id of Object.keys(THEME_PRICES)) expect(BOARD_THEMES).toContain(id);
    for (const id of Object.keys(PIECE_SET_PRICES)) {
      expect(PIECE_SETS).toContain(id);
      expect(isStoryItem({ kind: 'pieceSet', id: id as never })).toBe(false);
    }
    for (const id of Object.keys(FLAIR_PRICES)) {
      const f = FLAIRS.find((x) => x.id === id);
      expect(f, id).toBeDefined();
      expect(['story', 'supporter']).not.toContain(f!.track);
    }
    for (const i of shopItems()) expect(i.price).toBeGreaterThan(0);
  });

  it('no longer grants sold items as path or achievement rewards', () => {
    for (const r of REWARDS) {
      if (r.item.kind === 'theme' || r.item.kind === 'pieceSet' || r.item.kind === 'flair') {
        expect(cosmeticPrice(r.item.kind, r.item.id), r.id).toBeNull();
      }
    }
  });

  it('grandfathers every sold item that had an old unlock', () => {
    for (const u of LEGACY_UNLOCKS) expect(cosmeticPrice(u.kind, u.id), u.id).not.toBeNull();
    const all = legacyOwned(10_000, new Set(ACHIEVEMENTS.map((a) => a.id)));
    expect(all.length).toBe(LEGACY_UNLOCKS.length);
    expect(legacyOwned(10, new Set())).toEqual([{ kind: 'theme', id: 'walnut' }]);
  });

  it('says what a tile needs', () => {
    const owned = new Set(['theme:walnut']);
    expect(shopStatus('theme', 'default', owned, 0)).toEqual({ state: 'free' });
    expect(shopStatus('theme', 'walnut', owned, 0)).toEqual({ state: 'owned', price: THEME_PRICES.walnut });
    expect(shopStatus('theme', 'rose', owned, 1000)).toEqual({ state: 'buy', price: THEME_PRICES.rose });
    expect(shopStatus('theme', 'rose', owned, 100)).toEqual({ state: 'short', price: THEME_PRICES.rose, short: THEME_PRICES.rose! - 100 });
  });
});

describe('achievement gold', () => {
  it('gives every achievement a tier', () => {
    for (const a of ACHIEVEMENTS) expect(ACHIEVEMENT_TIER[a.id], a.id).toBeDefined();
    for (const id of Object.keys(ACHIEVEMENT_TIER)) expect(ACHIEVEMENTS.some((a) => a.id === id), id).toBe(true);
  });

  it('pays the tier amount, capped when the server cannot verify the metric', () => {
    for (const a of ACHIEVEMENTS) {
      const full = ACHIEVEMENT_GOLD_TIERS[ACHIEVEMENT_TIER[a.id] - 1];
      expect(achievementGold(a.id)).toBe(SERVER_VERIFIED_METRICS.has(a.metric) ? full : Math.min(full, UNVERIFIED_ACHIEVEMENT_GOLD));
    }
    expect(achievementGold('nope')).toBe(0);
  });
});
