import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useGoldStore } from '../../state/goldStore';
import { CoinIcon } from '../icons/CoinIcon';
import { shortGold } from '../../lib/gold';
import { useT } from '../../i18n/useT';

const reducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Rolls from the last shown value to `target`; the first value snaps (no roll from 0 on every load). */
function useRolling(target: number | null, ms = 650): number | null {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (target == null) return;
    if (from.current == null || reducedMotion() || target < from.current) {
      from.current = target;
      setShown(target);
      return;
    }
    const start = from.current;
    let t0: number | null = null;
    let raf = 0;
    const tick = (now: number) => {
      t0 ??= now;
      const p = Math.min(1, (now - t0) / ms);
      const v = Math.round(start + (1 - Math.pow(1 - p, 3)) * (target - start));
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

/**
 * The gold counter: where every coin flies (GoldHost aims at the visible
 * `[data-gold-chip]`). It bumps when a coin lands.
 */
export function GoldChip({ className, compact = false, rail = false, rankName }: { className?: string; compact?: boolean; rail?: boolean; rankName?: string }) {
  const t = useT();
  const display = useGoldStore((s) => s.display);
  const shown = useRolling(display);
  const [bump, setBump] = useState(false);
  const last = useRef(display);
  useEffect(() => {
    if (display != null && last.current != null && display > last.current) {
      setBump(true);
      const id = window.setTimeout(() => setBump(false), 260);
      last.current = display;
      return () => window.clearTimeout(id);
    }
    last.current = display;
  }, [display]);

  return (
    <span
      data-gold-chip=""
      data-testid="gold-chip"
      aria-label={t('gold.aria', { count: display ?? 0 })}
      className={clsx(
        'inline-flex min-w-0 items-center font-mono tabular-nums text-text-primary',
        // The collapsed rail: the coin over a short number ("1.2k"), centred.
        rail ? 'flex-col gap-0.5 text-[10px] font-bold leading-none' : 'gap-1.5 text-xs',
        className,
      )}
    >
      <CoinIcon className={clsx('h-4 w-4 shrink-0 transition-transform duration-200', bump && 'scale-125')} />
      <span data-testid="gold-balance" data-balance={shown ?? undefined}>
        {shown == null ? '–' : rail ? shortGold(shown) : shown.toLocaleString()}
      </span>
      {!compact && rankName && <span className="truncate font-sans font-semibold">{rankName}</span>}
    </span>
  );
}
