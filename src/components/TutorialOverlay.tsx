import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n/useT';

const GAP = 20;
const PAD = 8;
const CARD_W = 340;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** The target's box on screen, kept current through resizes and scrolls. */
function useTargetBox(getTarget: () => HTMLElement | null, key: unknown): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  const getRef = useRef(getTarget);
  getRef.current = getTarget;
  useLayoutEffect(() => {
    const el = getRef.current();
    if (!el) {
      setBox(null);
      return;
    }
    // Bring a tip's target on screen before measuring (the plan controls can sit below the fold).
    const r0 = el.getBoundingClientRect();
    if (r0.top < 0 || r0.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' });
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [key]);
  return box;
}

/** Beside the target when there is room, else under it, else above it, else pinned to the foot. */
function cardStyle(box: Box | null, cardH: number): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD_W, vw - 24);
  if (!box) return { left: (vw - width) / 2, bottom: 12, width };
  const clampTop = (t: number) => Math.max(12, Math.min(vh - cardH - 12, t));
  const clampLeft = (l: number) => Math.max(12, Math.min(vw - width - 12, l));
  if (vw - (box.left + box.width) >= width + GAP + 12) {
    return { left: box.left + box.width + GAP, top: clampTop(box.top + box.height / 2 - cardH / 2), width };
  }
  if (vh - (box.top + box.height) >= cardH + GAP) {
    return { left: clampLeft(box.left + box.width / 2 - width / 2), top: box.top + box.height + GAP / 2, width };
  }
  if (box.top >= cardH + GAP) {
    return { left: clampLeft(box.left + box.width / 2 - width / 2), top: box.top - cardH - GAP / 2, width };
  }
  return { left: clampLeft(box.left + box.width / 2 - width / 2), bottom: 12, width };
}

/**
 * A first-visit tutorial over the page (first drill, /openings): the screen
 * dims except the element the tip is about, and a card beside it reads the
 * tip with Skip and Next. Escape skips; Enter, Space and → go on. It takes
 * every click, so the tips are read before the page is used.
 */
export function TutorialOverlay({
  step,
  steps,
  text,
  getTarget,
  onNext,
  onSkip,
  testId,
}: {
  /** 1-based. */
  step: number;
  steps: number;
  text: string;
  /** The element this tip spotlights (null: the whole screen dims). */
  getTarget: () => HTMLElement | null;
  onNext: () => void;
  onSkip: () => void;
  testId: string;
}) {
  const t = useT();
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [cardH, setCardH] = useState(200);
  const box = useTargetBox(getTarget, step);
  // Shown once the target has held still (walkthrough F15): the first drill's
  // board grows out of its loading placeholder, and a spotlight drawn on the
  // placeholder used to slide across the screen to the real board.
  const [settled, setSettled] = useState(false);
  const boxKey = box ? `${Math.round(box.top)}:${Math.round(box.left)}:${Math.round(box.width)}:${Math.round(box.height)}` : 'none';
  useEffect(() => {
    if (settled) return;
    const id = window.setTimeout(() => setSettled(true), 160);
    return () => window.clearTimeout(id);
  }, [boxKey, settled]);

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [step, box, text]);
  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [step]);

  const nextFn = useRef(onNext);
  const skipFn = useRef(onSkip);
  nextFn.current = onNext;
  skipFn.current = onSkip;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skipFn.current();
      else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') nextFn.current();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] transition-opacity duration-200 ${settled ? 'opacity-100' : 'opacity-0'}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testId}-text`}
      data-testid={testId}
      data-settled={settled || undefined}
    >
      {box ? (
        <div
          aria-hidden
          className={`pointer-events-none fixed border-2 border-surface ${settled ? 'transition-all duration-200' : ''}`}
          style={{
            top: box.top - PAD,
            left: box.left - PAD,
            width: box.width + PAD * 2,
            height: box.height + PAD * 2,
            boxShadow: '0 0 0 9999px rgba(20, 18, 16, 0.62)',
          }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 bg-[rgba(20,18,16,0.62)]" />
      )}
      <div ref={cardRef} className="fixed border-2 border-text-primary bg-surface p-5 shadow-card" style={cardStyle(box, cardH)}>
        <div className="flex items-center gap-1.5">
          {Array.from({ length: steps }, (_, i) => (
            <span key={i} aria-hidden className={i < step ? 'h-1.5 w-6 bg-text-primary' : 'h-1.5 w-6 bg-border'} />
          ))}
          <span className="ml-auto font-mono text-xs tabular-nums">
            {step}/{steps}
          </span>
        </div>
        <p id={`${testId}-text`} className="mt-4 text-lg leading-snug text-text-primary" data-testid={`${testId}-text`}>
          {text}
        </p>
        <div className="mt-5 flex items-center justify-between gap-3">
          <button type="button" className="btn-ghost h-10 px-3 text-xs" onClick={onSkip} data-testid={`${testId}-skip`}>
            {t('walk.skip')}
          </button>
          <button ref={nextRef} type="button" className="btn-primary h-10 px-5 text-sm" onClick={onNext} data-testid={`${testId}-next`}>
            {step < steps ? t('walk.next') : t('walk.gotIt')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
