/**
 * Pure rules for the signed-out landing demo ("Get my plan"): when a run is a
 * repeat, which errors look the name up on the other site, which offer the
 * sample plan, and whether the finished result needs scrolling into view.
 */
import type { DemoErrorCode, DemoPlatform } from '../services/landingDemoService';

export interface DemoInput {
  platform: DemoPlatform;
  username: string;
}

/** Same site and the same name (usernames are case-insensitive on both sites). */
export function sameDemoInput(a: DemoInput | null | undefined, b: DemoInput | null | undefined): boolean {
  if (!a || !b) return false;
  return a.platform === b.platform && a.username.trim().toLowerCase() === b.username.trim().toLowerCase();
}

/** A miss on one site: worth checking whether the name lives on the other one. */
export function shouldLookUpOtherPlatform(code: DemoErrorCode, isSample: boolean): boolean {
  return !isSample && (code === 'not-found' || code === 'no-games');
}

/**
 * Errors where the visitor's own run can't go further right now, so the sample
 * plan is the way forward. Not after a failed sample (no loop), and not when
 * the engine can't start (the sample needs it too).
 */
export function canOfferSample(code: DemoErrorCode, isSample: boolean): boolean {
  if (isSample) return false;
  return code !== 'engine-failed' && code !== 'aborted';
}

/** Errors a plain retry can fix (the site was slow or busy, or the engine hiccuped). */
export function canRetry(code: DemoErrorCode): boolean {
  return code === 'network' || code === 'timeout' || code === 'rate-limited' || code === 'engine-failed';
}

export type DemoErrorTitleKey =
  | 'demo.notFound'
  | 'demo.title.noGames'
  | 'demo.title.tooShort'
  | 'demo.title.busy'
  | 'demo.title.slow'
  | 'demo.title.engine'
  | 'demo.couldNotRun';

export function demoErrorTitleKey(code: DemoErrorCode): DemoErrorTitleKey {
  switch (code) {
    case 'not-found':
      return 'demo.notFound';
    case 'no-games':
      return 'demo.title.noGames';
    case 'too-short':
      return 'demo.title.tooShort';
    case 'rate-limited':
      return 'demo.title.busy';
    case 'timeout':
    case 'network':
      return 'demo.title.slow';
    case 'engine-failed':
      return 'demo.title.engine';
    default:
      return 'demo.couldNotRun';
  }
}

/**
 * Scroll the finished result into view unless its top is already on screen
 * (below the sticky top bar, in the upper 40% of the viewport), so a visitor who
 * scrolled down to it themselves is never yanked.
 */
export function needsScrollIntoView(top: number, viewportHeight: number, topBar = 80): boolean {
  return top < topBar || top > viewportHeight * 0.4;
}
