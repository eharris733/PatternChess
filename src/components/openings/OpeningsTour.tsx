import { useEffect, useState } from 'react';

/** Per user and browser: the three /openings tips show once (like the first drill's walkthrough). */
const KEY = 'pc:openings-tour:';

export function openingsTourPending(uid: string | null | undefined): boolean {
  if (!uid) return false;
  try {
    return localStorage.getItem(KEY + uid) !== 'done';
  } catch {
    return false;
  }
}

function finish(uid: string): void {
  try {
    localStorage.setItem(KEY + uid, 'done');
  } catch {
    // nothing to remember
  }
}

/**
 * The first visit's three tips on /openings (2026-12-16 review, item 6):
 * what the four cards are (and the Elo at stake), the score, and the
 * Working on / Leave out of plan controls. Shown as `TutorialOverlay`, like
 * the first drill's walkthrough: the page dims except the part each tip is about.
 */
export function useOpeningsTour(uid: string | null | undefined, ready: boolean) {
  const [step, setStep] = useState<number | null>(() => (openingsTourPending(uid) ? 0 : null));
  const active = ready && step != null && step < 3;
  // Shown once: the first visit it appears on uses it up.
  useEffect(() => {
    if (active && uid) finish(uid);
  }, [active, uid]);
  const next = () => setStep((s) => (s == null ? s : s + 1));
  const skip = () => setStep(3);
  return { active, step: step ?? 0, next, skip };
}
