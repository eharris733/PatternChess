import { describe, expect, it } from 'vitest';
import {
  perkGoldPerDay,
  GOLD_RATES,
  MASTERED_CYCLE,
  backpay,
  comboBonus,
  drillGoldReason,
  formatMultiplier,
  goldMultiplier,
  nextComboRung,
  shortGold,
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

  it('shortens a balance to four characters for the collapsed sidebar', () => {
    expect([0, 31, 999, 1000, 1234, 9999, 12_345, 999_999, 1_250_000].map(shortGold)).toEqual(['0', '31', '999', '1k', '1.2k', '9.9k', '12k', '999k', '1.2M']);
  });

  it('names the next combo rung', () => {
    expect(nextComboRung(0)).toEqual({ more: 3, bonus: 0.2 });
    expect(nextComboRung(1)).toEqual({ more: 2, bonus: 0.2 });
    expect(nextComboRung(3)).toEqual({ more: 2, bonus: 0.5 });
    expect(nextComboRung(7)).toEqual({ more: 3, bonus: 1 });
    expect(nextComboRung(10)).toBeNull();
  });

  it('pays the combo from 3 in a row: +20%, 5 +50%, 10 +100%', () => {
    expect([0, 1, 2].map(comboBonus)).toEqual([0, 0, 0]);
    expect([3, 4].map(comboBonus)).toEqual([0.2, 0.2]);
    expect([5, 9].map(comboBonus)).toEqual([0.5, 0.5]);
    expect([10, 57].map(comboBonus)).toEqual([1, 1]);
  });

  it('stacks gear + streak + combo with no total cap, then doubles for a Baron', () => {
    // The mockup's day: gear +18%, a 7-day streak, 4 in a row.
    const day = { gear: 0.18, streak: streakBonus(7), combo: comboBonus(4) };
    expect(totalBonus(day)).toBeCloseTo(0.73);
    expect(formatMultiplier(goldMultiplier(day, false))).toBe('×1.73');
    expect(formatMultiplier(goldMultiplier(day, true))).toBe('×3.46');
    // Each part keeps its own ceiling (gear +100%, streak +50%, combo +100%); the stack adds up.
    expect(totalBonus({ gear: 5 })).toBe(1);
    expect(totalBonus({ streak: 3 })).toBe(0.5);
    expect(totalBonus({ combo: 4 })).toBe(1);
    expect(totalBonus({ gear: 1, streak: 0.5, combo: 1 })).toBe(2.5);
    expect(goldMultiplier({ gear: 1, streak: 0.5, combo: 1 }, false)).toBe(3.5);
    expect(goldMultiplier({ gear: 1, streak: 0.5, combo: 1 }, true)).toBe(7);
  });

  it('breaks a payout into whole parts that add up, in stack order', () => {
    const b = payoutBreakdown(100, { baron: false, gear: 0.18, streak: 0.35, combo: 0.2 });
    expect(b).toEqual({ base: 100, gear: 18, streak: 35, combo: 20, baron: 0, total: 173 });
    // Every part at its ceiling: 1 + 0.5 + 1 = +250%, nothing scaled down.
    const full = payoutBreakdown(10, { baron: true, gear: 1, streak: 0.5, combo: 1 });
    expect(full).toEqual({ base: 10, gear: 10, streak: 5, combo: 10, baron: 35, total: 70 });
    for (const base of [1, 3, 5, 8, 15, 40]) {
      const p = payoutBreakdown(base, { baron: false, gear: 0.07, streak: 0.15, combo: 0.5 });
      expect(p.base + p.gear + p.streak + p.combo + p.baron).toBe(p.total);
      expect(p.total).toBe(payout(base, { baron: false, bonusPct: 0.07, streak: 0.15, combo: 0.5 }));
    }
  });

  it('pays a nonzero bonus at least 1 gold, never 0 (2026-12-30 audit)', () => {
    // A +4% Cudgel on a 5-gold solve: 5.2 rounded was 5.
    expect(payoutBreakdown(5, { baron: false, gear: 0.04 })).toEqual({ base: 5, gear: 1, streak: 0, combo: 0, baron: 0, total: 6 });
    expect(payoutBreakdown(5, { baron: false, streak: 0.05 })).toMatchObject({ streak: 1, total: 6 });
    expect(payoutBreakdown(5, { baron: false })).toMatchObject({ total: 5 });
    expect(payoutBreakdown(0, { baron: false, gear: 0.5 })).toMatchObject({ total: 0 });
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

describe('perkGoldPerDay (audit 4.2)', () => {
  const day = { positions: 10, openings: 3, endgames: 2, rent: 10 };
  it('prices a perk on the player’s usual day', () => {
    expect(perkGoldPerDay('positions', 5, day)).toBe(3); // 10 × 5 gold × 5%
    expect(perkGoldPerDay('endgames', 10, day)).toBe(3); // 2 × 15 × 10%
    expect(perkGoldPerDay('all', 4, day)).toBe(4); // (50 + 9 + 30) × 4%
    expect(perkGoldPerDay('rent', 10, day)).toBe(1);
  });
  it('never says 0 for a perk that pays, and stays quiet for perks that aren’t daily', () => {
    expect(perkGoldPerDay('openings', 1, day)).toBe(1);
    expect(perkGoldPerDay('mastery', 10, day)).toBeNull();
    expect(perkGoldPerDay('jumps', 10, day)).toBeNull();
    expect(perkGoldPerDay('rent', 10, { ...day, rent: 0 })).toBeNull();
  });
});
