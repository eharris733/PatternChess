import { describe, expect, it } from 'vitest';
import { ProfileFreshness } from './profileFreshness';

// The Casual → Regular bug: a profile re-read that left before the player
// picked Casual landed afterwards and put the old Regular row back.
describe('ProfileFreshness', () => {
  it('drops a read that started before a write', () => {
    const f = new ProfileFreshness();
    const staleRead = f.beginRead();
    const end = f.beginWrite();
    expect(f.canApply(staleRead)).toBe(false);
    end();
    expect(f.canApply(staleRead)).toBe(false);
    expect(f.canApply(f.beginRead())).toBe(true);
  });

  it('drops a read made while a write is pending', () => {
    const f = new ProfileFreshness();
    const end = f.beginWrite();
    const read = f.beginRead();
    expect(f.canApply(read)).toBe(false);
    end();
    end(); // ending twice is harmless
    expect(f.canApply(f.beginRead())).toBe(true);
  });

  it('applies reads when nothing was written', () => {
    const f = new ProfileFreshness();
    expect(f.canApply(f.beginRead())).toBe(true);
  });
});
