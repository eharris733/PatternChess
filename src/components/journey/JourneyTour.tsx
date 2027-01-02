import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

export interface TourStep {
  /** What the spotlight frames (several elements: their joint box). */
  target: () => Array<Element | null>;
  /** No Next button: the step ends when the player does the thing (the first jump). */
  wait?: boolean;
  /** Place the bubble outside these instead of the spotlight (the knight's steps: outside the whole board, so it never covers the squares it points at). */
  placeBy?: () => Array<Element | null>;
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function box(els: Array<Element | null>) {
  const rs = els.filter((e): e is Element => !!e).map((e) => e.getBoundingClientRect());
  if (!rs.length) return null;
  const l = Math.min(...rs.map((r) => r.left));
  const tp = Math.min(...rs.map((r) => r.top));
  const rt = Math.max(...rs.map((r) => r.right));
  const b = Math.max(...rs.map((r) => r.bottom));
  return { left: l - 8, top: tp - 8, width: rt - l + 16, height: b - tp + 16 };
}

/**
 * The journey's first-visit tour: a spotlight on one part of the page and a
 * bubble that explains it (copy `tour.1`…`tour.5`). `step` is controlled by
 * the route, so a "wait" step moves on when the player acts.
 */
export function JourneyTour({
  steps,
  step,
  hidden,
  onNext,
  onSkip,
  textKey = (i) => `tour.${i + 1}` as MessageKey,
  testId = 'journey-tour',
}: {
  steps: TourStep[];
  step: number;
  hidden: boolean;
  onNext: () => void;
  onSkip: () => void;
  /** Each step's copy (default `tour.1`…: the journey's). */
  textKey?: (step: number) => MessageKey;
  testId?: string;
}) {
  const t = useT();
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<ReturnType<typeof box>>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const s = steps[step];

  const place = useCallback(() => {
    if (!s) return;
    const spotBox = box(s.target());
    setSpot(spotBox);
    const r = (s.placeBy && box(s.placeBy())) || spotBox;
    const b = bubbleRef.current;
    if (!r || !b) return;
    const bw = b.offsetWidth;
    const bh = b.offsetHeight;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const clampTop = (y: number) => Math.max(8, Math.min(vh - bh - 8, y));
    let top = r.top + r.height + 12;
    let left = Math.max(8, Math.min(vw - bw - 8, r.left));
    if (top + bh > vh - 8) top = r.top - bh - 12;
    if (top < 8) {
      // Neither below nor above fits (a short screen): beside it, right then left, before covering it.
      if (r.left + r.width + 12 + bw <= vw - 8) {
        left = r.left + r.width + 12;
        top = clampTop(r.top);
      } else if (r.left - 12 - bw >= 8) {
        left = r.left - 12 - bw;
        top = clampTop(r.top);
      } else top = Math.min(vh - bh - 8, r.top + 12);
    }
    setPos({ top, left });
  }, [s]);

  useEffect(() => {
    if (!s || hidden) return;
    const first = s.target().find((e) => !!e);
    first?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    const id = window.setTimeout(place, reduced() ? 0 : 380);
    bubbleRef.current?.querySelector<HTMLButtonElement>('[data-tour-next]')?.focus();
    return () => window.clearTimeout(id);
  }, [s, hidden, place]);

  useLayoutEffect(() => {
    if (hidden) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { passive: true });
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place);
    };
  }, [place, hidden]);

  if (!s || hidden) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[55]" data-testid={testId} data-step={step + 1}>
      {spot && <div className="jr-spot" style={spot} />}
      <div ref={bubbleRef} className="jr-bubble card pointer-events-auto !p-4" style={pos} role="dialog" aria-label={t('tour.step', { n: step + 1, total: steps.length })}>
        <div className="mb-1.5 font-mono text-[11px] font-bold">{t('tour.step', { n: step + 1, total: steps.length })}</div>
        <p className="mb-2.5 text-text-primary">{t(textKey(step))}</p>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="min-h-11 text-sm underline" onClick={onSkip} data-testid="tour-skip">
            {t('tour.skip')}
          </button>
          {!s.wait && (
            <button type="button" className="btn-primary !h-10" onClick={onNext} data-tour-next="" data-testid="tour-next">
              {step === steps.length - 1 ? t('tour.done') : t('tour.next')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
