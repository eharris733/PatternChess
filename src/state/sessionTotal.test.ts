import { describe, expect, it } from 'vitest';
import type { Blunder } from '../models/blunder';
import { sessionTotalOf } from './trainingStore';
import { costPhrase } from '../components/training/DrillPanel';
import { currentT } from '../i18n/useT';

const tactic = (id: string): Blunder => ({ id, kind: 'tactic' }) as Blunder;
const opening = (id: string): Blunder => ({ id, kind: 'opening' }) as Blunder;
const base = { attemptedBlunderIds: new Set<string>(), dailyCap: null, openingsCap: null, goalAttempted: 0 };

describe('sessionTotalOf', () => {
  it('counts every position when nothing caps the session', () => {
    expect(sessionTotalOf({ ...base, blunders: [tactic('a'), tactic('b'), opening('c')] })).toBe(3);
  });

  it('stops at the daily caps, per kind', () => {
    const blunders = [tactic('a'), tactic('b'), tactic('c'), opening('d'), opening('e')];
    expect(sessionTotalOf({ ...base, blunders, dailyCap: 2, openingsCap: 1 })).toBe(3);
  });

  it('stays fixed while the session runs, however many rows join the queue', () => {
    const start = { ...base, blunders: [tactic('a'), tactic('b')], dailyCap: 5 };
    expect(sessionTotalOf(start)).toBe(2);
    const mid = {
      ...start,
      blunders: [tactic('a'), tactic('b'), ...'cdefghij'.split('').map(tactic)],
      attemptedBlunderIds: new Set(['a', 'b']),
      goalAttempted: 2,
    };
    expect(sessionTotalOf(mid)).toBe(5);
  });

  it('counts a requeued copy of a tried position once', () => {
    expect(
      sessionTotalOf({ ...base, blunders: [tactic('a'), tactic('b'), tactic('a')], attemptedBlunderIds: new Set(['a']), goalAttempted: 1 }),
    ).toBe(2);
  });
});

describe('costPhrase', () => {
  const t = currentT();
  it('names mates', () => {
    // Had mate in 1 (9999), the move left a roughly level position.
    expect(costPhrase(9999, 0, t)).toBe('missed mate in 1');
    // After the move the opponent mates in 2.
    expect(costPhrase(0, 9998, t)).toBe('allows mate in 2');
  });
  it('names material', () => {
    expect(costPhrase(100, 200, t)).toBe('like losing a piece');
    expect(costPhrase(0, 900, t)).toBe('like losing a queen');
    expect(costPhrase(0, 30, t)).toBeNull();
  });
});
