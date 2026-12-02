import { describe, expect, it } from 'vitest';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../preview/sample';
import type { EmailData } from '../templates/types';
import { pickSlots, pickVariant, v, variantId, variantSlotIds, type VariantPool } from './variants';

const D: EmailData = SAMPLE_MINIMAL;
const POOL: VariantPool = [v('s1', () => 'one'), v('s2', () => 'two'), v('s3', () => 'three')];

describe('pickVariant', () => {
  it('is deterministic for a seed', () => {
    for (let i = 0; i < 50; i++) {
      const seed = `user-${i}|2026-12-01|daily_plan|subject`;
      expect(pickVariant(POOL, D, seed)).toEqual(pickVariant(POOL, D, seed));
    }
  });

  it('spreads over every variant across seeds', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(pickVariant(POOL, D, `u${i}|2026-12-01`).id);
    expect(seen).toEqual(new Set(['s1', 's2', 's3']));
  });

  it('changes with the local date for the same player', () => {
    const days = new Set<string>();
    for (let day = 1; day <= 28; day++) days.add(pickVariant(POOL, D, `u1|2026-12-${String(day).padStart(2, '0')}`).id);
    expect(days.size).toBeGreaterThan(1);
  });

  it('skips variants that return null', () => {
    const pool: VariantPool = [v('s1', () => 'always'), v('s2', (d) => (d.featured ? 'featured' : null))];
    for (let i = 0; i < 40; i++) {
      expect(pickVariant(pool, SAMPLE_MINIMAL, `seed${i}`)).toEqual({ id: 's1', value: 'always' });
    }
    const ids = new Set(Array.from({ length: 40 }, (_, i) => pickVariant(pool, SAMPLE_FULL, `seed${i}`).id));
    expect(ids).toEqual(new Set(['s1', 's2']));
  });

  it('avoids the variant the player got last time when it can', () => {
    for (let i = 0; i < 40; i++) {
      const seed = `seed${i}`;
      const first = pickVariant(POOL, D, seed);
      const next = pickVariant(POOL, D, seed, first.id);
      expect(next.id).not.toBe(first.id);
    }
    // With a single renderable variant, it repeats rather than failing.
    const one: VariantPool = [v('s1', () => 'x'), v('s2', () => null)];
    expect(pickVariant(one, D, 'seed', 's1').id).toBe('s1');
  });

  it('honours a forced id (previews) when it renders', () => {
    expect(pickVariant(POOL, D, 'seed', null, new Set(['s3'])).id).toBe('s3');
    const pool: VariantPool = [v('s1', () => 'x'), v('s2', () => null)];
    expect(pickVariant(pool, D, 'seed', null, new Set(['s2'])).id).toBe('s1');
  });

  it('throws when nothing renders (pool[0] must always render)', () => {
    expect(() => pickVariant([v('s1', () => null)], D, 'seed')).toThrow(/no renderable variant/);
  });
});

describe('pickSlots', () => {
  const slots = {
    subject: [v('s1', () => 'S1'), v('s2', () => 'S2')] as VariantPool,
    opener: [v('o1', () => 'O1'), v('o2', () => 'O2'), v('o3', () => 'O3')] as VariantPool,
  };

  it('combines the slot ids into one variant id, in slot order', () => {
    const { values, variant } = pickSlots('daily_plan', 'en', slots, D);
    expect(variant).toMatch(/^daily_plan:s[12]\.o[123]$/);
    const ids = variantSlotIds(variant);
    expect(values.subject).toBe(ids.has('s1') ? 'S1' : 'S2');
  });

  it('avoids every slot id of the last variant', () => {
    for (let i = 0; i < 30; i++) {
      const d = { ...D, variantSeed: `u${i}|2026-12-01` };
      const first = pickSlots('daily_plan', 'en', slots, d).variant;
      const again = pickSlots('daily_plan', 'en', slots, { ...d, lastVariant: first }).variant;
      const a = variantSlotIds(first);
      for (const id of variantSlotIds(again)) expect(a.has(id)).toBe(false);
    }
  });

  it('marks non-English copy in the id and parses it back', () => {
    expect(variantId('daily_plan', 'es', ['s1', 'o2'])).toBe('daily_plan@es:s1.o2');
    expect(variantSlotIds('daily_plan@es:s1.o2')).toEqual(new Set(['s1', 'o2']));
    expect(variantSlotIds(null)).toEqual(new Set());
  });

  it('applies a preview override per slot', () => {
    expect(pickSlots('daily_plan', 'en', slots, { ...D, variantOverride: 's2.o3' }).variant).toBe('daily_plan:s2.o3');
  });

  it('rejects duplicate ids across slots', () => {
    expect(() => pickSlots('daily_plan', 'en', { a: [v('x1', () => 'a')], b: [v('x1', () => 'b')] }, D)).toThrow(/duplicate/);
  });
});
