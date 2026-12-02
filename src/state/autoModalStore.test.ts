import { beforeEach, describe, expect, it } from 'vitest';
import { useAutoModalStore } from './autoModalStore';

describe('autoModalStore', () => {
  beforeEach(() => useAutoModalStore.getState().reset());

  it('gives a visit to the first claimer only', () => {
    useAutoModalStore.getState().enter('/dashboard');
    useAutoModalStore.getState().claim('onboarding');
    useAutoModalStore.getState().claim('reward');
    expect(useAutoModalStore.getState().owner).toBe('onboarding');
  });

  it('frees the slot on a new page, not on the same one', () => {
    useAutoModalStore.getState().enter('/dashboard');
    useAutoModalStore.getState().claim('onboarding');
    useAutoModalStore.getState().enter('/dashboard');
    expect(useAutoModalStore.getState().owner).toBe('onboarding');
    useAutoModalStore.getState().enter('/path');
    expect(useAutoModalStore.getState().owner).toBeNull();
    useAutoModalStore.getState().claim('reward');
    expect(useAutoModalStore.getState().owner).toBe('reward');
  });
});
