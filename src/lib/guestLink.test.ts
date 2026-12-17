import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./analytics', () => ({ track: vi.fn() }));

import { clearPlanResume, markGuestLinking, peekPlanResume } from './guestLink';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

describe('plan resume after the guest wall', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: new MemoryStorage() });
  });

  it('is set by the wall click, read without consuming, then cleared', () => {
    expect(peekPlanResume()).toBe(false);
    markGuestLinking({ provider: 'google', attempted: 5, solved: 4 });
    expect(peekPlanResume()).toBe(true);
    expect(peekPlanResume()).toBe(true);
    clearPlanResume();
    expect(peekPlanResume()).toBe(false);
  });

  it('expires after an hour', () => {
    markGuestLinking({ provider: 'google', attempted: 5, solved: 4 });
    expect(peekPlanResume(Date.now() + 61 * 60_000)).toBe(false);
  });
});
