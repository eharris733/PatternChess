import { describe, expect, it } from 'vitest';
import { PLAN_KNIGHT } from './planKnights';
import { itemById } from './equipment';
import { COMMITMENT_PRESET_ORDER } from './dailyGoal';

describe('PLAN_KNIGHT (walkthrough P2)', () => {
  it('names real gear, one item per slot', () => {
    for (const ids of Object.values(PLAN_KNIGHT)) {
      const slots = ids.map((id) => itemById(id)?.slot);
      expect(slots).not.toContain(undefined);
      expect(new Set(slots).size).toBe(slots.length);
    }
  });
  it('arms a bigger plan with more gear', () => {
    const counts = COMMITMENT_PRESET_ORDER.map((l) => PLAN_KNIGHT[l].length);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
  });
});
