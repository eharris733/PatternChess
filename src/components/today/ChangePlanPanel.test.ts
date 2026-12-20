import { describe, expect, it } from 'vitest';
import { defaultPlanOrder } from '../../lib/planPrefs';
import { moveTo, planToSave, stepCount } from './ChangePlanPanel';

const suggested = defaultPlanOrder(null);
const improver = { train: 10, openings: 3, endgames: 2, play: 1 };

describe('planToSave', () => {
  it('stores nothing of its own for the suggested plan', () => {
    expect(planToSave(suggested, improver, suggested, 'regular')).toEqual({
      goals: { level: 'regular', positionsPerDay: 10, gamesPerDay: 1 },
      plan: null,
    });
  });
  it('keeps the plan name when only the order changed', () => {
    const order = defaultPlanOrder(['endgames']);
    const saved = planToSave(order, improver, suggested, 'regular');
    expect(saved.goals.level).toBe('regular');
    expect(saved.plan).toEqual({ order, base: 'regular' });
  });
  it('becomes Custom with its own counts', () => {
    const saved = planToSave(suggested, { ...improver, openings: 5 }, suggested, 'regular');
    expect(saved.goals).toMatchObject({ level: 'custom', openings: 5, endgames: 2 });
    expect(saved.plan).toMatchObject({ openings: 5, endgames: 2, base: 'regular' });
  });
  it("never takes another level's name", () => {
    // 15 blunders and 1 game is Serious too, but this player started from Regular.
    expect(planToSave(['train', 'play'], { ...improver, train: 15 }, suggested, 'regular').goals.level).toBe('custom');
  });
  it('a removed Play goal asks for no games', () => {
    const saved = planToSave(['endgames', 'train'], improver, suggested, 'regular');
    expect(saved.goals.gamesPerDay).toBe(0);
    expect(saved.plan?.order).toEqual(['endgames', 'train']);
  });
});

describe('stepCount', () => {
  it('moves blunders by fives and the rest by one', () => {
    expect([stepCount('train', 10, 1), stepCount('train', 7, 1), stepCount('train', 7, -1), stepCount('train', 5, -1)]).toEqual([15, 10, 5, 0]);
    expect([stepCount('openings', 3, 1), stepCount('endgames', 1, -1), stepCount('endgames', 0, 1)]).toEqual([4, 0, 1]);
  });
});

describe('moveTo', () => {
  it('puts a dragged goal where it was dropped', () => {
    expect(moveTo(['train', 'openings', 'endgames'], 2, 0)).toEqual(['endgames', 'train', 'openings']);
    expect(moveTo(['train', 'openings', 'endgames'], 0, 1)).toEqual(['openings', 'train', 'endgames']);
  });
});
