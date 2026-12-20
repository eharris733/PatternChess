import { describe, expect, it } from 'vitest';
import { defaultPlanOrder, planOrder, sanitizePlanPrefs, stepRemoved } from './planPrefs';

describe('defaultPlanOrder', () => {
  it('puts the chosen focus first, in the order it was picked', () => {
    expect(defaultPlanOrder(null)).toEqual(['train', 'openings', 'endgames', 'lesson', 'play']);
    expect(defaultPlanOrder(['endgames'])[0]).toBe('endgames');
    expect(defaultPlanOrder(['openings', 'endgames']).slice(0, 3)).toEqual(['openings', 'endgames', 'train']);
    expect(defaultPlanOrder(['tactics', 'endgames']).slice(0, 3)).toEqual(['train', 'endgames', 'openings']);
  });
});

describe('planOrder', () => {
  it("keeps the player's own order and what they took out", () => {
    const prefs = { order: ['play', 'endgames'] as const };
    const order = planOrder({ order: [...prefs.order] }, ['openings']);
    expect(order.filter((s) => s !== 'lesson')).toEqual(['play', 'endgames']);
    expect(stepRemoved({ order: ['play'] }, 'train')).toBe(true);
    expect(stepRemoved(null, 'train')).toBe(false);
  });
  it('shows a course followed later, before Play', () => {
    expect(planOrder({ order: ['endgames', 'play'] }, null)).toEqual(['endgames', 'lesson', 'play']);
  });
});

describe('sanitizePlanPrefs', () => {
  it('drops unknown goals and duplicates, clamps counts, and needs one goal', () => {
    expect(sanitizePlanPrefs({ order: ['train', 'train', 'chores'], openings: 900, endgames: 0 })).toEqual({
      order: ['train'],
      openings: 20,
      endgames: 1,
    });
    expect(sanitizePlanPrefs({ order: [] })).toBeNull();
    expect(sanitizePlanPrefs({ order: ['lesson'] })).toBeNull();
    expect(sanitizePlanPrefs(null)).toBeNull();
  });
});
