const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The first element matching `selector` that is on screen (the HUD chip hides on phones). */
function visible(selector: string): Element | null {
  for (const el of Array.from(document.querySelectorAll(selector))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/** Coins that spring up from `from` and fly into the gold counter (`[data-gold-chip]`, or `to`). */
export function coinBurst(from: Element | null, n = 10, to?: Element | null): void {
  if (!from || reduced()) return;
  const target = to ?? visible('[data-journey-gold]') ?? visible('[data-gold-chip]');
  if (!target) return;
  const g = target.getBoundingClientRect();
  const f = from.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const b = document.createElement('div');
    b.className = 'jr-burst';
    const sx = f.left + f.width / 2 + (Math.random() - 0.5) * f.width * 0.6;
    const sy = f.top + f.height / 2 + (Math.random() - 0.5) * f.height * 0.6;
    b.style.left = `${sx}px`;
    b.style.top = `${sy}px`;
    document.body.appendChild(b);
    b.animate(
      [
        { transform: 'translate(0,0) scale(.4)', opacity: 0 },
        { transform: `translate(${(Math.random() - 0.5) * 80}px, ${-40 - Math.random() * 50}px) scale(1.1)`, opacity: 1, offset: 0.35 },
        { transform: `translate(${g.left + 8 - sx}px, ${g.top + 8 - sy}px) scale(.6)`, opacity: 1 },
      ],
      { duration: 700 + i * 40, easing: 'cubic-bezier(.3,.7,.4,1)' },
    ).onfinish = () => b.remove();
  }
}

/** A gold ring that pulses out from an element (the portrait when gear goes on). */
export function flash(el: Element | null): void {
  if (!el || reduced()) return;
  (el as HTMLElement).animate(
    [{ boxShadow: '0 0 0 0 #E4B842' }, { boxShadow: '0 0 0 8px #E4B842' }, { boxShadow: '0 0 0 0 #E4B842' }],
    { duration: 700 },
  );
}

/** A little shake, for "not yet". */
export function nudge(el: Element | null): void {
  if (!el || reduced()) return;
  (el as HTMLElement).animate(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }],
    { duration: 300 },
  );
}
