import { describe, expect, it } from 'vitest';
import { ITEMS, PERK_SCALE, perkTotals, perkValue, loadoutFor, shownItemIds } from './equipment';
import { RARITIES } from './armoryArt';
import { JOURNEY_MAPS, checkJump, knightMoves, mapById } from './journey';
import { GOLD_RATES, goldMultiplier } from './gold';

describe('equipment', () => {
  it('gives every item a perk that grows with rarity', () => {
    for (const scale of Object.values(PERK_SCALE)) for (let i = 1; i < scale.length; i++) expect(scale[i]).toBeGreaterThan(scale[i - 1]);
    for (const item of ITEMS) expect(perkValue(item.perk, item.rarity)).toBeGreaterThan(0);
    // Every blacksmith level raises the perk (no "+4% → +4%" upgrade).
    for (const item of ITEMS) for (let lv = 2; lv <= 5; lv++) expect(perkValue(item.perk, item.rarity, lv)).toBeGreaterThan(perkValue(item.perk, item.rarity, lv - 1));
  });

  it('has unique ids and every slot from common to legendary', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    for (const slot of ['helm', 'armour', 'weapon', 'shield', 'cloak', 'boots', 'banner'] as const) {
      const rarities = new Set(ITEMS.filter((i) => i.slot === slot).map((i) => i.rarity));
      for (const r of RARITIES) expect(rarities, `${slot} ${r}`).toContain(r);
    }
  });

  it('lets any item go in its slot and adds perks up', () => {
    const pick = ['crown-helm', 'cudgel', 'tower-shield'].map((id) => ITEMS.find((i) => i.id === id)!);
    const l = loadoutFor(pick);
    expect(l.helm?.shape).toBe('crowned');
    expect(l.weapon?.shape).toBe('club');
    const t = perkTotals(pick);
    expect(t.all).toBe(10);
    expect(t.positions).toBe(3);
    expect(t.endgames).toBe(12);
  });

  it('leaves hidden slots off the picture and keeps their perks', () => {
    const pick = ['crown-helm', 'cudgel', 'tower-shield'].map((id) => ITEMS.find((i) => i.id === id)!);
    const l = loadoutFor(pick, ['helm', 'shield']);
    expect(l.helm).toBeNull();
    expect(l.shield).toBeNull();
    expect(l.weapon?.shape).toBe('club');
    expect(perkTotals(pick).all).toBe(10);
    const owned = [
      { id: 'crown-helm', equipped: true },
      { id: 'cudgel', equipped: true },
      { id: 'straw-hood', equipped: false },
    ];
    expect(shownItemIds(owned, ['helm'])).toEqual(['cudgel']);
    expect(shownItemIds(owned)).toEqual(['crown-helm', 'cudgel']);
  });
});

describe('journey', () => {
  it('reaches every square of every map from the start', () => {
    for (const m of JOURNEY_MAPS) {
      expect(Object.keys(m.squares)).toHaveLength(m.size * m.size);
      for (const sq of Object.values(m.squares)) expect(sq.dist).toBeGreaterThanOrEqual(0);
    }
  });

  it('puts only real items on squares and gives the first map three free first jumps', () => {
    for (const m of JOURNEY_MAPS)
      for (const s of Object.values(m.squares)) if (s.prize.type === 'item') expect(ITEMS.some((i) => i.id === (s.prize as { id: string }).id)).toBe(true);
    const hamlet = mapById('hamlet')!;
    expect(knightMoves(hamlet.start, hamlet.size)).toHaveLength(3);
  });

  it('checks jumps: knight moves only, crowns for Barons, gold, first jump free', () => {
    const m = mapById('hamlet')!;
    const base = { at: m.start, claimed: new Set<string>(), gold: 0, baron: false, discountPct: 0, firstJump: true };
    expect(checkJump(m, base, 'a3')).toEqual({ ok: true, cost: 0 });
    expect(checkJump(m, base, 'b2').ok).toBe(false);
    const later = { ...base, firstJump: false, at: 'c2', claimed: new Set(['c2']) };
    expect(checkJump(m, later, 'e3')).toMatchObject({ ok: false, reason: 'baron_only' });
    expect(checkJump(m, { ...later, baron: true, gold: 10_000 }, 'e3').ok).toBe(true);
    expect(checkJump(m, later, 'a3')).toMatchObject({ ok: false, reason: 'short' });
  });

  it('paces the Hamlet: about 2–4 weeks free, about half that as a Baron', () => {
    const m = mapById('hamlet')!;
    const free = Object.values(m.squares).filter((s) => !s.crown).reduce((a, s) => a + s.cost, 0);
    // A Regular plan: 10 positions, 3 openings, 2 endgames, the plan bonus,
    // with a typical streak bonus (+20%) and combo bonus (+15%), no gear.
    const base = 10 * GOLD_RATES.position + 3 * GOLD_RATES.opening + 2 * GOLD_RATES.endgame + GOLD_RATES.daily_plan;
    const typical = { gear: 0, streak: 0.2, combo: 0.15 };
    const day = base * goldMultiplier(typical, false);
    const baronDay = base * goldMultiplier(typical, true);
    expect(free / day).toBeGreaterThan(14);
    expect(free / day).toBeLessThan(28);
    expect(free / baronDay).toBeGreaterThan(7);
    expect(free / baronDay).toBeLessThan(14);
  });
});

describe('purses (audit 4.2)', () => {
  it('an ordinary purse pays less than its square costs; only a crown purse pays more', () => {
    for (const map of JOURNEY_MAPS) {
      for (const sq of Object.values(map.squares)) {
        if (sq.prize.type !== 'gold' || sq.cost === 0 || sq.prize.amount === 0) continue;
        if (sq.crown) expect(sq.prize.amount, `${map.id} ${sq.sq}`).toBeGreaterThan(sq.cost);
        else expect(sq.prize.amount, `${map.id} ${sq.sq}`).toBeLessThan(sq.cost);
      }
    }
  });
});
