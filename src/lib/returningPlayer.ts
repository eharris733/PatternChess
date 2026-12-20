/**
 * Has a real account (never a landing guest) signed in on this device?
 * (2026-12-19) The landing page then offers Sign in first, so a player who
 * signed out doesn't type their username into a new visitor account. Kept
 * after sign-out, dropped when the account is deleted.
 */
const KEY = 'pc:returning';

export function isReturningPlayer(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function markReturningPlayer(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    // Private mode: the landing page shows the username form.
  }
}

export function forgetReturningPlayer(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}
