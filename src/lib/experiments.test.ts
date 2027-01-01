import { describe, expect, it } from 'vitest';
import { idShare, pickVariant } from './experiments';

const V = ['knight', 'none'] as const;

describe('pickVariant', () => {
  it('uses the flag when it names a variant', () => {
    expect(pickVariant(V, 'u1', 'k', 'none')).toEqual({ variant: 'none', source: 'flag' });
    expect(pickVariant(V, 'u1', 'k', 'knight')).toEqual({ variant: 'knight', source: 'flag' });
  });

  it('falls back to a stable hash for a missing or unknown flag', () => {
    const a = pickVariant(V, 'guest-42', 'k', undefined);
    expect(a.source).toBe('hash');
    expect(pickVariant(V, 'guest-42', 'k', true)).toEqual(a);
    expect(pickVariant(V, 'guest-42', 'k', 'control')).toEqual(a);
  });

  it('splits ids about evenly', () => {
    let knight = 0;
    for (let i = 0; i < 2000; i++) if (pickVariant(V, `id-${i}`, 'knight-before-wall', undefined).variant === 'knight') knight++;
    expect(knight).toBeGreaterThan(900);
    expect(knight).toBeLessThan(1100);
  });

  it('gives shares in [0, 1) that depend on the salt', () => {
    const s = idShare('x', 'a');
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(1);
    expect(idShare('x', 'b')).not.toBe(s);
  });
});
