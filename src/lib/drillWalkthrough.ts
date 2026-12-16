/**
 * The first drill after the onboarding plan (2026-12-16) shows three tips:
 * whose game it is, the move they played, and what to find. The plan's
 * "Start with blunders" marks it pending; the walkthrough clears it once
 * shown, so it appears once per browser.
 */
const KEY = 'pc:drill-walkthrough';

export function markWalkthroughPending(): void {
  try {
    localStorage.setItem(KEY, 'pending');
  } catch {
    // storage blocked: no walkthrough
  }
}

export function walkthroughPending(): boolean {
  try {
    return localStorage.getItem(KEY) === 'pending';
  } catch {
    return false;
  }
}

export function finishWalkthrough(): void {
  try {
    localStorage.setItem(KEY, 'done');
  } catch {
    // nothing to remember
  }
}
