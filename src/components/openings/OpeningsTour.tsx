import { useEffect, useState } from 'react';
import { useT } from '../../i18n/useT';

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

/** Which part of the cards the current tip points at (outlined in gold). */
export type TourFocus = 'cards' | 'score' | 'controls' | null;

/**
 * The first visit's three tips on /openings (2026-12-16 review, item 6):
 * what the four cards are (and the Elo at stake), the score, and the
 * Working on / Leave out of plan controls. A card at the foot of the screen,
 * like `DrillWalkthrough`, so it never covers the cards it talks about.
 */
export function useOpeningsTour(uid: string | null | undefined, ready: boolean) {
  const [step, setStep] = useState<number | null>(() => (openingsTourPending(uid) ? 0 : null));
  const active = ready && step != null && step < 3;
  const focus: TourFocus = !active ? null : step === 0 ? 'cards' : step === 1 ? 'score' : 'controls';
  // Shown once: the first visit it appears on uses it up.
  useEffect(() => {
    if (active && uid) finish(uid);
  }, [active, uid]);
  const next = () => setStep((s) => (s == null ? s : s + 1));
  return { active, step: step ?? 0, focus, next };
}

export function OpeningsTourCard({ step, text, onNext }: { step: number; text: string; onNext: () => void }) {
  const t = useT();
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-30 flex justify-center pb-[env(safe-area-inset-bottom)]">
      <div
        className="pointer-events-auto flex w-full max-w-md items-center gap-3 border-2 border-text-primary bg-surface px-3 py-2 shadow-card"
        role="status"
        data-testid="openings-tour"
      >
        <span className="font-mono text-xs tabular-nums shrink-0">{`${step + 1} / 3`}</span>
        <p className="flex-1 text-sm text-text-primary" data-testid="openings-tour-text">
          {text}
        </p>
        <button type="button" className="btn-outline h-8 px-3 text-xs shrink-0" onClick={onNext} data-testid="openings-tour-next">
          {step < 2 ? t('walk.next') : t('walk.gotIt')}
        </button>
      </div>
    </div>
  );
}
