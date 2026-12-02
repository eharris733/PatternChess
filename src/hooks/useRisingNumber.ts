import { useEffect, useRef, useState } from 'react';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const easeOutCubic = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));

/**
 * A running total for display: it starts at `target` (so the first paint and
 * the prerendered HTML already show the real number, never a 0 that counts up)
 * and only ever moves up. A higher target glides up from the shown value; a
 * lower one is ignored, so a public counter never visibly goes down.
 */
export function useRisingNumber(target: number, durationMs = 900): number {
  const [value, setValue] = useState(target);
  const valueRef = useRef(target);
  valueRef.current = value;

  useEffect(() => {
    const from = valueRef.current;
    if (!(target > from)) return;
    if (prefersReducedMotion()) {
      setValue(target);
      return;
    }
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      if (start === null) start = now;
      const p = Math.min((now - start) / durationMs, 1);
      setValue(Math.max(from, Math.round(from + easeOutCubic(p) * (target - from))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return value;
}
