import { describe, expect, it, vi } from 'vitest';
import type { DailyPlan } from '../../hooks/useDailyPlan';
import { continueFocus } from '../../routes/training/trainingFocus';
import { goToPlanStep, minCap, nextStepAfter, planRunCaps, planStepFocus } from './planRun';

function plan(over: Partial<DailyPlan> = {}): DailyPlan {
  return {
    goals: { level: 'regular', positionsPerDay: 10, gamesPerDay: 1 },
    drillsToday: 0,
    openingsGoal: 3,
    openingsToday: 0,
    openingsDue: 2,
    practiceNext: false,
    showLesson: false,
    lessonDoneToday: false,
    lessonTarget: null,
    trainDone: false,
    trainIdle: false,
    openingsDone: false,
    openingsIdle: false,
    endgamesDone: false,
    endgamesIdle: false,
    showPlay: true,
    gamesToday: 0,
    ...over,
  } as unknown as DailyPlan;
}

describe('planRunCaps', () => {
  it('is uncapped outside a plan run', () => {
    expect(planRunCaps({}, plan())).toEqual({ positions: null, openings: null });
  });

  it('stops a Train run at what the goal still needs, with no opening drills', () => {
    expect(planRunCaps({ planRun: true }, plan({ drillsToday: 4 }))).toEqual({ positions: 6, openings: 0 });
    expect(planRunCaps({ planRun: true }, plan({ drillsToday: 12 }))).toEqual({ positions: 0, openings: 0 });
  });

  it('stops an Openings run at the openings still needed', () => {
    expect(planRunCaps({ planRun: true, kindFilter: 'opening' }, plan({ openingsToday: 1 }))).toEqual({
      positions: null,
      openings: 2,
    });
  });
});

describe('minCap', () => {
  it('treats null as unlimited', () => {
    expect(minCap(null, null)).toBeNull();
    expect(minCap(null, 5)).toBe(5);
    expect(minCap(3, null)).toBe(3);
    expect(minCap(3, 5)).toBe(3);
  });
});

describe('nextStepAfter', () => {
  it('walks Train → Openings → Endgames → Play', () => {
    expect(nextStepAfter(plan(), 'train')).toBe('openings');
    expect(nextStepAfter(plan({ trainDone: true }), 'openings')).toBe('endgames');
    expect(nextStepAfter(plan({ trainDone: true, openingsDone: true }), 'endgames')).toBe('play');
  });

  it('skips idle steps and ends when everything is done', () => {
    expect(nextStepAfter(plan({ openingsIdle: true }), 'train')).toBe('endgames');
    expect(
      nextStepAfter(plan({ trainDone: true, openingsDone: true, endgamesDone: true, gamesToday: 1 }), 'endgames'),
    ).toBeNull();
  });

  it('drops Play when there is nowhere to play', () => {
    expect(nextStepAfter(plan({ trainDone: true, openingsDone: true, showPlay: false }), 'endgames')).toBeNull();
  });
});

describe('planStepFocus', () => {
  it('marks the focus as a plan run and practises ahead when nothing is due', () => {
    expect(planStepFocus('train', plan())).toEqual({ planRun: true });
    expect(planStepFocus('train', plan({ practiceNext: true }))).toEqual({ planRun: true, practiceAhead: true });
    expect(planStepFocus('openings', plan({ openingsDue: 0 }))).toEqual({
      planRun: true,
      kindFilter: 'opening',
      returnTo: '/openings',
      practiceAhead: true,
    });
  });
});

describe('goToPlanStep', () => {
  it('restarts /training in place when it can, else navigates', () => {
    const navigate = vi.fn();
    const startFocus = vi.fn();
    expect(goToPlanStep('openings', plan(), { navigate, guard: () => true, startFocus })).toBe(true);
    expect(startFocus).toHaveBeenCalledWith(expect.objectContaining({ planRun: true, kindFilter: 'opening' }));
    expect(goToPlanStep('endgames', plan(), { navigate, guard: () => true })).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/endgames?plan=1');
  });

  it('stops at a used-up daily limit', () => {
    const navigate = vi.fn();
    expect(goToPlanStep('train', plan(), { navigate, guard: () => false })).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('Play opens the bot ladder in the app', () => {
    const navigate = vi.fn();
    expect(goToPlanStep('play', plan(), { navigate, guard: () => true })).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/play');
  });
});

describe('continueFocus', () => {
  it('"Keep training" leaves the plan run', () => {
    expect(continueFocus({ planRun: true, kindFilter: 'opening', returnTo: '/openings' })).toEqual({
      kindFilter: 'opening',
      returnTo: '/openings',
    });
  });
});
