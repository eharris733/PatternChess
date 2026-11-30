import { useEffect, useRef, useState } from 'react';
import { CheckIcon } from '../icons/CheckIcon';
import { LockIcon } from '../icons/LockIcon';
import { useT } from '../../i18n/useT';

/** Seconds before a plan run moves on by itself. */
export const PLAN_AUTO_ADVANCE_S = 3;

/**
 * Between two steps of a plan run: "10 blunders fixed. Next: Review 3
 * openings", a 3-second countdown, "Go now" and "Stop here". `auto` off (a
 * step that links out, or one the daily limit locks) waits for the button.
 */
export function PlanInterstitial({
  doneLine,
  nextTitle,
  action,
  onGo,
  onStop,
  auto = true,
  locked = false,
  href = null,
}: {
  doneLine: string;
  nextTitle: string;
  action: string;
  onGo: () => void;
  onStop: () => void;
  auto?: boolean;
  /** The next step's daily limit is used up: the button opens the limit sheet. */
  locked?: boolean;
  /** The next step links out (Play on Lichess / Chess.com). */
  href?: string | null;
}) {
  const t = useT();
  const counting = auto && !locked && !href;
  const [left, setLeft] = useState(PLAN_AUTO_ADVANCE_S);
  const fired = useRef(false);
  const onGoRef = useRef(onGo);
  onGoRef.current = onGo;

  useEffect(() => {
    if (!counting) return;
    const started = Date.now();
    const id = window.setInterval(() => {
      const remaining = PLAN_AUTO_ADVANCE_S - Math.floor((Date.now() - started) / 1000);
      setLeft(Math.max(0, remaining));
      if (remaining <= 0 && !fired.current) {
        fired.current = true;
        window.clearInterval(id);
        onGoRef.current();
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [counting]);

  const go = () => {
    if (fired.current) return;
    fired.current = true;
    onGo();
  };

  // The ring empties over the countdown (CSS animation, so it stays smooth).
  const R = 22;
  const C = 2 * Math.PI * R;

  return (
    <div className="max-w-md mx-auto card text-center flex flex-col items-center gap-4" data-testid="plan-interstitial">
      <span className="inline-flex h-12 w-12 items-center justify-center border-2 border-text-primary bg-correct text-white">
        <CheckIcon className="h-7 w-7" />
      </span>
      <h1 className="heading-lg">{doneLine}</h1>
      <div className="flex flex-col gap-1">
        <span className="label">{t('planRun.next')}</span>
        <span className="text-text-primary" data-testid="plan-interstitial-next">
          {nextTitle}
        </span>
      </div>
      {counting && (
        <div className="relative h-14 w-14" aria-live="polite" data-testid="plan-countdown">
          <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90" aria-hidden>
            <circle cx="28" cy="28" r={R} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth="4" />
            <circle
              cx="28"
              cy="28"
              r={R}
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              className="text-gold-dark plan-countdown-ring"
              strokeDasharray={C}
              style={{ animationDuration: `${PLAN_AUTO_ADVANCE_S}s`, ['--ring-c' as string]: `${C}` }}
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center font-mono text-lg">{left}</span>
        </div>
      )}
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="btn-primary w-full" onClick={onStop}>
          {action}
        </a>
      ) : (
        <button type="button" className="btn-primary w-full" onClick={go} data-testid="plan-go">
          {locked && <LockIcon className="h-4 w-4 mr-2" />}
          {counting ? t('planRun.goNow') : action}
        </button>
      )}
      <button type="button" className="btn-outline w-full" onClick={onStop} data-testid="plan-stop">
        {t('planRun.stop')}
      </button>
    </div>
  );
}
