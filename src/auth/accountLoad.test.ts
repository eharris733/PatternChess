import { describe, expect, it, vi } from 'vitest';
import { AccountTimeoutError, readWithRetries } from './accountLoad';

const fast = { delays: [1, 1], timeoutMs: 20 };

describe('readWithRetries', () => {
  it('retries a failed read until it answers', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue('profile');
    const onRetry = vi.fn();
    await expect(readWithRetries(read, { ...fast, onRetry })).resolves.toBe('profile');
    expect(read).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it('gives up after the last retry', async () => {
    const read = vi.fn().mockRejectedValue(new Error('down'));
    await expect(readWithRetries(read, fast)).rejects.toThrow('down');
    expect(read).toHaveBeenCalledTimes(3);
  });
  it('counts a read that never answers as failed', async () => {
    const read = vi.fn(() => new Promise<string>(() => {}));
    await expect(readWithRetries(read, fast)).rejects.toBeInstanceOf(AccountTimeoutError);
    expect(read).toHaveBeenCalledTimes(3);
  });
  it('stops at once for an error no retry can fix, or once cancelled', async () => {
    const read = vi.fn().mockRejectedValue(new Error('no_user'));
    await expect(readWithRetries(read, { ...fast, giveUp: () => true })).rejects.toThrow('no_user');
    await expect(readWithRetries(read, { ...fast, cancelled: () => true })).rejects.toThrow('no_user');
    expect(read).toHaveBeenCalledTimes(2);
  });
});
