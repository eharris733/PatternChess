import { describe, expect, it } from 'vitest';
import { GOLD_RATES, MASTERED_CYCLE, backpay, drillGoldReason, payout, rankPurse, type DrillGoldInput } from './gold';
import { SPACED_REPETITION_DAYS } from '../models/blunder';

const drill = (p: Partial<DrillGoldInput>): DrillGoldInput => ({
  source: 'blunder',
  kind: 'tactic',
  due: true,
  solvedFirstTry: true,
  storedCycle: 0,
  storedFailed: false,
  ...p,
});

describe('gold rules', () => {
  it('masters on the same rung as the SR ladder', () => {
    expect(MASTERED_CYCLE).toBe(SPACED_REPETITION_DAYS.length);
  });

  it('pays harder work more: mastery > endgame > one position', () => {
    expect(GOLD_RATES.mastery).toBeGreaterThan(GOLD_RATES.endgame);
    expect(GOLD_RATES.endgame).toBeGreaterThan(GOLD_RATES.redemption);
    expect(GOLD_RATES.redemption).toBeGreaterThan(GOLD_RATES.position);
    expect(GOLD_RATES.position).toBeGreaterThan(GOLD_RATES.opening);
    expect(GOLD_RATES.opening).toBeGreaterThan(GOLD_RATES.practice);
    expect(GOLD_RATES.endgame_mastery).toBeGreaterThan(GOLD_RATES.mastery);
  });

  it('names what a drill pays for', () => {
    expect(drillGoldReason(drill({}))).toBe('position');
    expect(drillGoldReason(drill({ solvedFirstTry: false }))).toBeNull();
    expect(drillGoldReason(drill({ due: false }))).toBe('practice');
    expect(drillGoldReason(drill({ storedFailed: true }))).toBe('redemption');
    expect(drillGoldReason(drill({ kind: 'opening' }))).toBe('opening');
    expect(drillGoldReason(drill({ kind: 'endgame' }))).toBe('endgame');
    expect(drillGoldReason(drill({ source: 'scenario', kind: undefined }))).toBe('endgame');
    expect(drillGoldReason(drill({ storedCycle: 3 }))).toBe('mastery');
    expect(drillGoldReason(drill({ storedCycle: 3, source: 'scenario' }))).toBe('endgame_mastery');
    // Already mastered: a maintenance review pays like any position.
    expect(drillGoldReason(drill({ storedCycle: 4 }))).toBe('position');
  });

  it('applies equipment (capped at +100%), then doubles for a Baron', () => {
    expect(payout(5, { baron: false })).toBe(5);
    expect(payout(5, { baron: true })).toBe(10);
    expect(payout(10, { baron: false, bonusPct: 0.15 })).toBe(12);
    expect(payout(10, { baron: true, bonusPct: 5 })).toBe(40);
  });

  it('pays rank purses from rank 2 and back-pay at half rates', () => {
    expect(rankPurse(1)).toBe(0);
    expect(rankPurse(2)).toBe(200);
    expect(rankPurse(12)).toBe(1200);
    expect(backpay({ positions: 10, openings: 0, endgames: 0, mastered: 0 })).toBe(25);
    expect(backpay({ positions: 0, openings: 0, endgames: 2, mastered: 1 })).toBe(35);
  });
});
