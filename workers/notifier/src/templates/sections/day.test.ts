import { describe, expect, it } from 'vitest';
import { SAMPLE_MINIMAL } from '../../preview/sample';
import { dayLine, daySection, daySubject } from './day';

const on = (localDow: number, seed = SAMPLE_MINIMAL.variantSeed) => ({ ...SAMPLE_MINIMAL, localDow, variantSeed: seed });

describe('day-of-week flavour (feature 10)', () => {
  it('has a line on Monday, Wednesday, Friday, Saturday and Sunday', () => {
    for (const dow of [1, 3, 5, 6, 7]) {
      const line = dayLine(on(dow));
      expect(line, `dow ${dow}`).toBeTruthy();
      expect(daySection(on(dow))).toEqual([{ kind: 'p', html: line }]);
    }
  });

  it('says nothing on Tuesday and Thursday, or for an out-of-range day', () => {
    for (const dow of [2, 4, 0, 8]) {
      expect(dayLine(on(dow))).toBeNull();
      expect(daySection(on(dow))).toEqual([]);
    }
  });

  it('matches the day it is sent on', () => {
    expect(dayLine(on(1))).toMatch(/week|Monday/);
    expect(dayLine(on(5))).toMatch(/Friday|weekend/i);
    expect(dayLine(on(6))).toMatch(/Saturday/);
    expect(dayLine(on(7))).toMatch(/week/);
  });

  it('rotates between the lines of a day by player and date, deterministically', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const d = on(1, `u${i}|2026-12-07`);
      expect(dayLine(d)).toBe(dayLine(d));
      seen.add(dayLine(d)!);
    }
    expect(seen.size).toBe(2);
  });

  it('builds a day subject on Monday, Friday and Sunday only, and never for zero blunders', () => {
    expect(daySubject(on(1), 10)).toBe('New week: fix 10 blunders to start it');
    expect(daySubject(on(5), 1)).toBe("Fix 1 blunder before the weekend's games");
    expect(daySubject(on(7), 3)).toBe('Close out the week by fixing 3 blunders');
    for (const dow of [2, 3, 4, 6]) expect(daySubject(on(dow), 10)).toBeNull();
    expect(daySubject(on(1), 0)).toBeNull();
    expect(daySubject(on(1), 999)!.length).toBeLessThanOrEqual(70);
  });

  it('uses no emoji and stays short', () => {
    for (let dow = 1; dow <= 7; dow++) {
      for (let i = 0; i < 10; i++) {
        const line = dayLine(on(dow, `u${i}`));
        if (line) {
          expect(line).not.toMatch(/\p{Extended_Pictographic}/u);
          expect(line.length).toBeLessThanOrEqual(140);
        }
      }
    }
  });
});
