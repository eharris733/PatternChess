import { describe, expect, it } from 'vitest';
import { KNIGHT_STEP_SINCE, needsKnightStep } from './knightStep';

const fresh = { guest: false, avatar: null, createdAt: '2026-12-30T09:00:00.000Z', doneHere: false };

describe('needsKnightStep', () => {
  it('asks a new account with no saved face, once', () => {
    expect(needsKnightStep(fresh)).toBe(true);
    // Done: a saved face (Continue, or Skip saving the default), or the local mark.
    expect(needsKnightStep({ ...fresh, avatar: { skin: 's1' } })).toBe(false);
    expect(needsKnightStep({ ...fresh, doneHere: true })).toBe(false);
  });

  it('never forces existing accounts or guests through it', () => {
    expect(needsKnightStep({ ...fresh, createdAt: '2026-12-29T23:59:59.000Z' })).toBe(false);
    expect(needsKnightStep({ ...fresh, createdAt: KNIGHT_STEP_SINCE })).toBe(true);
    expect(needsKnightStep({ ...fresh, guest: true })).toBe(false);
    expect(needsKnightStep({ ...fresh, createdAt: null })).toBe(false);
    expect(needsKnightStep({ ...fresh, createdAt: new Date('2027-01-02') })).toBe(true);
  });
});
