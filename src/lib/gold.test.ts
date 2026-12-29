import { describe, expect, it } from 'vitest';
import {
  GOLD_RATES,
  MASTERED_CYCLE,
  backpay,
  comboBonus,
  drillGoldReason,
  formatMultiplier,
  goldMultiplier,
  payout,
  payoutBreakdown,
  rankPurse,
  streakBonus,
  totalBonus,
  type DrillGoldInput,
} from './gold';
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

  it('pays +5% a streak day, up to +50% at 10 days', () => {
    expect(streakBonus(0)).toBe(0);
    expect(streakBonus(1)).toBe(0.05);
    expect(streakBonus(7)).toBe(0.35);
    expect(streakBonus(10)).toBe(0.5);
    expect(streakBonus(400)).toBe(0.5);
    expect(streakBonus(-3)).toBe(0);
  });

  it('pays the combo from 3 in a row: +20%, 5 +50%, 10 +100%', () => {
    expect([0, 1, 2].map(comboBonus)).toEqual([0, 0, 0]);
    expect([3, 4].map(comboBonus)).toEqual([0.2, 0.2]);
    expect([5, 9].map(comboBonus)).toEqual([0.5, 0.5]);
    expect([10, 57].map(comboBonus)).toEqual([1, 1]);
  });

  it('stacks gear + streak + combo, caps the lot at +150%, then doubles for a Baron', () => {
    // The mockup's day: gear +18%, a 7-day streak, 4 in a row.
    const day = { gear: 0.18, streak: streakBonus(7), combo: comboBonus(4) };
    expect(totalBonus(day)).toBeCloseTo(0.73);
    expect(formatMultiplier(goldMultiplier(day, false))).toBe('×1.73');
    expect(formatMultiplier(goldMultiplier(day, true))).toBe('×3.46');
    // Each part is capped on its own (gear +100%, streak +50%, combo +100%) and the stack at +150%.
    expect(totalBonus({ gear: 5 })).toBe(1);
    expect(totalBonus({ gear: 1, streak: 0.5, combo: 1 })).toBe(1.5);
    expect(goldMultiplier({ gear: 1, streak: 0.5, combo: 1 }, true)).toBe(5);
  });

  it('breaks a payout into whole parts that add up, in stack order', () => {
    const b = payoutBreakdown(100, { baron: false, gear: 0.18, streak: 0.35, combo: 0.2 });
    expect(b).toEqual({ base: 100, gear: 18, streak: 35, combo: 20, baron: 0, total: 173 });
    // Over the cap the bonus shrinks in proportion: 1 + 0.5 + 1 = 2.5 → 1.5.
    const capped = payoutBreakdown(10, { baron: true, gear: 1, streak: 0.5, combo: 1 });
    expect(capped.total).toBe(50);
    expect(capped.gear + capped.streak + capped.combo).toBe(15);
    expect(capped.baron).toBe(25);
    for (const base of [1, 3, 5, 8, 15, 40]) {
      const p = payoutBreakdown(base, { baron: false, gear: 0.07, streak: 0.15, combo: 0.5 });
      expect(p.base + p.gear + p.streak + p.combo + p.baron).toBe(p.total);
      expect(p.total).toBe(payout(base, { baron: false, bonusPct: 0.07, streak: 0.15, combo: 0.5 }));
    }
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
