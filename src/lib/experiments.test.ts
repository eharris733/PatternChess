import { describe, expect, it, vi } from 'vitest';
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

describe('variantFor with a flag-only test', () => {
  it('keeps everyone on the control until the flag names a variant', async () => {
    vi.resetModules();
    let flag: unknown = undefined;
    vi.doMock('./analytics', () => ({ featureFlag: () => flag, captureEvent: vi.fn() }));
    const { variantFor, DAY0_LIMIT } = await import('./experiments');
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    expect(variantFor(DAY0_LIMIT, 'u1')).toBe('standard');
    expect(localStorage.getItem('pc:exp:day0-limit:u1')).toBeNull();
    flag = 'generous';
    expect(variantFor(DAY0_LIMIT, 'u1')).toBe('generous');
    flag = undefined;
    expect(variantFor(DAY0_LIMIT, 'u1')).toBe('generous');
    vi.doUnmock('./analytics');
    vi.unstubAllGlobals();
  });
});
