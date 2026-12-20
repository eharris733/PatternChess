/**
 * Loading the account again when it fails (2026-12-19 feedback: one failed
 * read left a signed-in player on a blank page until a reload).
 */

/** Waits before each automatic retry. After the last one fails, the player gets a button. */
export const ACCOUNT_RETRY_DELAYS_MS = [1200, 3000];
/** A read that hasn't answered by now counts as failed. */
export const ACCOUNT_TIMEOUT_MS = 8000;

/** ok: loading for the first time, or loaded. */
export type AccountLoad = 'ok' | 'retrying' | 'failed';

export class AccountTimeoutError extends Error {
  constructor() {
    super('The account took too long to load');
    this.name = 'AccountTimeoutError';
  }
}

export function withTimeout<T>(work: Promise<T>, ms = ACCOUNT_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new AccountTimeoutError()), ms);
    work.then(resolve, reject).finally(() => clearTimeout(id));
  });
}

/**
 * Run `read` until it answers: at once, then after each delay. `onRetry` fires
 * before every wait; `giveUp(err)` stops early for an error no retry can fix.
 */
export async function readWithRetries<T>(
  read: () => Promise<T>,
  opts: {
    onRetry?: () => void;
    giveUp?: (err: unknown) => boolean;
    cancelled?: () => boolean;
    delays?: readonly number[];
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const delays = opts.delays ?? ACCOUNT_RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      return await withTimeout(read(), opts.timeoutMs);
    } catch (err) {
      if (attempt >= delays.length || opts.giveUp?.(err) || opts.cancelled?.()) throw err;
      opts.onRetry?.();
      await new Promise((r) => setTimeout(r, delays[attempt]));
      if (opts.cancelled?.()) throw err;
    }
  }
}
