import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useAutoModalTurn } from '../../state/autoModalStore';
import { track } from '../../lib/analytics';
import { JourneyTour, type TourStep } from '../journey/JourneyTour';
import type { MessageKey } from '../../i18n/i18n';

export const dashTourKey = (uid: string) => `pc:dash-tour:${uid}`;

const el = (name: string) => () => [document.querySelector(`[data-tour="${name}"]`)];

const STEPS: TourStep[] = [{ target: el('knight') }, { target: el('workout') }, { target: el('explore') }];
const textKey = (i: number) => `dashTour.${i + 1}` as MessageKey;

function done(uid: string): boolean {
  try {
    return localStorage.getItem(dashTourKey(uid)) === 'done';
  } catch {
    // Private mode: no way to remember it, so never start it.
    return true;
  }
}

/**
 * The dashboard's first-visit tour (B2, 2027-01-01): three steps, the knight
 * → today's workout → Explore, each a spotlight and a line. Skip or finish
 * ends it for good on this browser (`pc:dash-tour:<uid>`). Waits until the
 * page has loaded (`ready`) and takes its turn with the other auto surfaces
 * (useAutoModalTurn), so it never lands on top of a reward or a rank-up.
 */
export function DashboardTour({ ready }: { ready: boolean }) {
  const { user } = useAuth();
  const uid = user?.id;
  const [step, setStep] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const wants = !!uid && ready && !over && (step != null || !done(uid));
  const turn = useAutoModalTurn('dashTour', wants);

  useEffect(() => {
    if (!wants || !turn || step != null) return;
    setStep(0);
    track('dash_tour_step', { step: 1 });
  }, [wants, turn, step]);

  const finish = useCallback(
    (skipped: boolean) => {
      if (step != null) track('dash_tour_step', { step: step + 1, skipped });
      setStep(null);
      setOver(true);
      if (!uid) return;
      try {
        localStorage.setItem(dashTourKey(uid), 'done');
      } catch {
        /* private mode */
      }
    },
    [step, uid],
  );

  const next = useCallback(() => {
    if (step == null) return;
    if (step >= STEPS.length - 1) return finish(false);
    track('dash_tour_step', { step: step + 2 });
    setStep(step + 1);
  }, [step, finish]);

  if (step == null) return null;
  return (
    <JourneyTour steps={STEPS} step={step} hidden={false} onNext={next} onSkip={() => finish(true)} textKey={textKey} testId="dash-tour" />
  );
}
