import { describe, expect, it } from 'vitest';
import {
  COMMITMENT_PRESETS,
  DEFAULT_DAILY_GOALS,
  dailyGoalsFromJson,
  goalsFor,
  planSummary,
  FREE_MAX_POSITIONS,
  effectiveGoals,
  needsSupporter,
  COMMITMENT_LABEL,
  COMMITMENT_PRESET_ORDER,
  levelForMinutes,
  openingsPerDay,
  playoutsPerDay,
  type CommitmentLevel,
} from './dailyGoal';

describe('goalsFor', () => {
  it('returns the preset numbers', () => {
    expect(goalsFor('serious')).toEqual({ level: 'serious', ...COMMITMENT_PRESETS.serious });
  });

  it('clamps custom values to the column bounds', () => {
    expect(goalsFor('custom', { positionsPerDay: 500, gamesPerDay: -3 })).toEqual({
      level: 'custom',
      positionsPerDay: 100,
      gamesPerDay: 0,
    });
  });
});

describe('dailyGoalsFromJson', () => {
  it('falls back to the default for profiles without the columns', () => {
    expect(dailyGoalsFromJson({})).toEqual(DEFAULT_DAILY_GOALS);
  });

  it('keeps the stored numbers and label', () => {
    expect(
      dailyGoalsFromJson({ commitment_level: 'casual', daily_positions_goal: 7, daily_games_goal: 2 }),
    ).toEqual({ level: 'casual', positionsPerDay: 7, gamesPerDay: 2 });
  });

  it('ignores an unknown level', () => {
    expect(
      dailyGoalsFromJson({ commitment_level: 'hardcore', daily_positions_goal: 12, daily_games_goal: 1 }).level,
    ).toBe('regular');
  });
});

describe('planSummary', () => {
  it('describes the whole day in plan order', () => {
    expect(planSummary(COMMITMENT_PRESETS.regular)).toBe('10 blunders, 3 opening reviews, 2 endgames, 1 game');
    expect(planSummary({ level: 'casual', ...COMMITMENT_PRESETS.casual })).toBe('5 blunders, 1 opening review, 1 endgame, 1 game');
    expect(planSummary({ level: 'serious', ...COMMITMENT_PRESETS.serious })).toBe('15 blunders, 3 opening reviews, 2 endgames, 1 game');
    expect(planSummary({ level: 'obsessed', ...COMMITMENT_PRESETS.obsessed })).toBe('20 blunders, 5 opening reviews, 2 endgames, 2 games');
  });

  it('leaves out the game when the plan has none, and pluralizes one position', () => {
    expect(planSummary({ positionsPerDay: 1, gamesPerDay: 0 })).toBe('1 blunder, 3 opening reviews, 2 endgames');
  });
});

describe('plan levels', () => {
  it('names the four plans and maps minutes to them', () => {
    expect(COMMITMENT_PRESET_ORDER.map((l) => COMMITMENT_LABEL[l])).toEqual(['Consistent', 'Improver', 'Serious', 'Prodigy']);
    expect(levelForMinutes(5)).toBe('casual');
    expect(levelForMinutes(10)).toBe('regular');
    expect(levelForMinutes(15)).toBe('serious');
    expect(levelForMinutes(20)).toBe('obsessed');
    expect(levelForMinutes(12)).toBe('regular');
  });

  it('per-plan openings and endgames, custom gets Improver', () => {
    expect(['casual', 'regular', 'serious', 'obsessed', 'custom'].map((l) => openingsPerDay(l as CommitmentLevel))).toEqual([1, 3, 3, 5, 3]);
    expect(['casual', 'regular', 'serious', 'obsessed', 'custom'].map((l) => playoutsPerDay(l as CommitmentLevel))).toEqual([1, 2, 2, 2, 2]);
    expect(openingsPerDay(null)).toBe(3);
  });
});

describe('supporter plans', () => {
  it('only goals past 20 need Supporter; every preset is free', () => {
    for (const level of COMMITMENT_PRESET_ORDER) expect(needsSupporter(goalsFor(level))).toBe(false);
    expect(needsSupporter(goalsFor('custom', { positionsPerDay: FREE_MAX_POSITIONS, gamesPerDay: 1 }))).toBe(false);
    expect(needsSupporter(goalsFor('custom', { positionsPerDay: FREE_MAX_POSITIONS + 1, gamesPerDay: 1 }))).toBe(true);
  });

  it("a free player's stored supporter plan reads as its free cap", () => {
    // An old Obsessed row kept its stored 30 (stored numbers win).
    const oldObsessed = dailyGoalsFromJson({ commitment_level: 'obsessed', daily_positions_goal: 30, daily_games_goal: 3 });
    expect(effectiveGoals(oldObsessed, false)).toEqual({ level: 'obsessed', positionsPerDay: FREE_MAX_POSITIONS, gamesPerDay: 3 });
    expect(effectiveGoals(goalsFor('custom', { positionsPerDay: 50, gamesPerDay: 4 }), false)).toEqual({
      level: 'custom',
      positionsPerDay: FREE_MAX_POSITIONS,
      gamesPerDay: 4,
    });
    expect(effectiveGoals(oldObsessed, true)).toEqual(oldObsessed);
    expect(effectiveGoals(goalsFor('regular'), false)).toEqual(goalsFor('regular'));
  });
});
