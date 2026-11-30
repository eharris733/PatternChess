import { describe, expect, it } from 'vitest';
import { causeVerdict, sanitizeOnboardingAnswers, type CauseCounts } from './onboardingQuestions';

const counts = (byCause: Partial<CauseCounts['byCause']>, total: number): CauseCounts => ({
  total,
  byCause: { hangingPieces: 0, missedTactics: 0, walkedIntoTactics: 0, openings: 0, endgames: 0, ...byCause },
});

describe('sanitizeOnboardingAnswers', () => {
  it('keeps known ids and drops the rest', () => {
    expect(sanitizeOnboardingAnswers({ lossCause: 'openings', goal: 'fun', extra: 1 })).toEqual({
      lossCause: 'openings',
      goal: 'fun',
      v: 1,
    });
    expect(sanitizeOnboardingAnswers({ lossCause: 'bogus', goal: 'otbPrep' })).toEqual({ goal: 'otbPrep', v: 1 });
  });

  it('returns null when nothing valid is left', () => {
    expect(sanitizeOnboardingAnswers({ lossCause: 'bogus' })).toBeNull();
    expect(sanitizeOnboardingAnswers(null)).toBeNull();
    expect(sanitizeOnboardingAnswers(['openings'])).toBeNull();
    expect(sanitizeOnboardingAnswers('openings')).toBeNull();
  });
});

describe('causeVerdict', () => {
  it('agrees when the answer is the biggest cause', () => {
    expect(causeVerdict('hangingPieces', counts({ hangingPieces: 14, walkedIntoTactics: 9 }, 31))).toEqual({
      kind: 'agree',
      cause: 'hangingPieces',
      count: 14,
      total: 31,
    });
  });

  it('agrees when the answer covers a quarter of the blunders even if not the top', () => {
    expect(causeVerdict('openings', counts({ openings: 8, walkedIntoTactics: 12 }, 32)).kind).toBe('agree');
  });

  it('names the bigger leak otherwise', () => {
    expect(causeVerdict('endgames', counts({ endgames: 3, walkedIntoTactics: 12 }, 31))).toEqual({
      kind: 'disagree',
      cause: 'endgames',
      count: 3,
      top: 'walkedIntoTactics',
      topCount: 12,
      total: 31,
    });
  });

  it('names the biggest leak for "not sure" or no answer', () => {
    expect(causeVerdict('notSure', counts({ missedTactics: 7, openings: 2 }, 10))).toEqual({
      kind: 'top',
      top: 'missedTactics',
      topCount: 7,
      total: 10,
    });
    expect(causeVerdict(null, counts({ openings: 2 }, 10)).kind).toBe('top');
  });

  it('has nothing to say without blunders', () => {
    expect(causeVerdict('openings', counts({}, 0))).toEqual({ kind: 'none' });
    expect(causeVerdict('notSure', counts({}, 9))).toEqual({ kind: 'none' });
  });

  it('waits for enough blunders before judging', () => {
    expect(causeVerdict('walkedIntoTactics', counts({ hangingPieces: 1 }, 2))).toEqual({ kind: 'none' });
    expect(causeVerdict('hangingPieces', counts({ hangingPieces: 5 }, 7))).toEqual({ kind: 'none' });
    expect(causeVerdict('hangingPieces', counts({ hangingPieces: 5 }, 8)).kind).toBe('agree');
  });
});
