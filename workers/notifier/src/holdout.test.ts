import { describe, expect, it } from 'vitest';
import { HOLDOUT_KINDS, holdoutPct, inHoldoutGroup, isHeldOut } from './holdout';

const uuid = (i: number) => `${i.toString(16).padStart(8, '0')}-1111-4111-8111-${(i * 7919).toString(16).padStart(12, '0')}`;

describe('holdout split', () => {
  it('holds out about 5% of players, stably', () => {
    const ids = Array.from({ length: 4000 }, (_, i) => uuid(i));
    const held = ids.filter((id) => inHoldoutGroup(id, 5));
    expect(held.length / ids.length).toBeGreaterThan(0.035);
    expect(held.length / ids.length).toBeLessThan(0.065);
    expect(ids.filter((id) => inHoldoutGroup(id, 5))).toEqual(held);
    // Case doesn't matter (ids are compared lowercase).
    expect(inHoldoutGroup(held[0].toUpperCase(), 5)).toBe(true);
    // Raising the share only adds players.
    for (const id of held) expect(inHoldoutGroup(id, 10)).toBe(true);
  });

  it('0 disables it', () => {
    expect(Array.from({ length: 500 }, (_, i) => uuid(i)).some((id) => inHoldoutGroup(id, 0))).toBe(false);
  });

  it('reads HOLDOUT_PCT with a default of 5', () => {
    expect(holdoutPct(undefined)).toBe(5);
    expect(holdoutPct('')).toBe(5);
    expect(holdoutPct('0')).toBe(0);
    expect(holdoutPct('12.5')).toBe(12.5);
    expect(holdoutPct('500')).toBe(100);
    expect(holdoutPct('nope')).toBe(5);
  });

  it('only holds back reminder kinds', () => {
    const id = Array.from({ length: 1000 }, (_, i) => uuid(i)).find((x) => inHoldoutGroup(x, 5))!;
    for (const kind of ['welcome', 'confirm', 'weekly_report', 'milestone'] as const) {
      expect(HOLDOUT_KINDS).not.toContain(kind);
      expect(isHeldOut(kind, id, 5)).toBe(false);
    }
    for (const kind of ['ready', 'streak_at_risk', 'daily_plan', 'winback', 'streak_saved', 'lesson_open'] as const) {
      expect(isHeldOut(kind, id, 5)).toBe(true);
    }
  });
});
