import { describe, expect, it } from 'vitest';
import type { Blunder } from '../models/blunder';
import { sessionTotalOf } from './trainingStore';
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
