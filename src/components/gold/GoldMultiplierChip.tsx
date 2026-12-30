import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useGoldStore } from '../../state/goldStore';
import { useGoldMultiplier } from '../../hooks/useGoldMultiplier';
import {
  COMBO_METER,
  MAX_TOTAL_BONUS,
  STREAK_BONUS_DAYS,
  comboBonus,
  formatMultiplier,
  goldMultiplier,
  totalBonus,
} from '../../lib/gold';
import { goldBonusFor } from '../../lib/equipment';
import { PixelFlameIcon } from '../icons/PixelFlameIcon';
import { useT } from '../../i18n/useT';

/** Today's multiplier parts: gear on a position, the server's streak, the live combo. */
export function useLiveMultiplier() {
  useGoldMultiplier();
  const mult = useGoldStore((s) => s.mult);
  const combo = useGoldStore((s) => s.combo);
  const baron = useGoldStore((s) => s.baron);
  const gear = mult.perks ? goldBonusFor('position', mult.perks) : 0;
  const parts = { gear, streak: mult.streakBonus, combo: comboBonus(combo) };
  return {
    parts,
    combo,
    streakDays: mult.streakDays,
    baron,
    total: totalBonus(parts),
    free: goldMultiplier(parts, false),
    baronMultiplier: goldMultiplier(parts, true),
    shown: goldMultiplier(parts, baron),
  };
}

const plusPct = (f: number) => `+${Math.round(f * 100)}%`;

const reducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The flame chip beside the gold counter: "×1.7", today's multiplier from
 * gear + streak + the current combo (a Baron's includes the double). It
 * bumps when the combo moves mid-drill. Tapping it opens the breakdown: a
 * popover beside the sidebar on a wide screen, a bottom sheet on a phone.
 */
export function GoldMultiplierChip({ className, compact = false, large = false }: { className?: string; compact?: boolean; large?: boolean }) {
  const t = useT();
  const live = useLiveMultiplier();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const [bump, setBump] = useState(false);
  const last = useRef(live.combo);
  useEffect(() => {
    if (live.combo === last.current) return;
    last.current = live.combo;
    if (reducedMotion()) return;
    setBump(true);
    const id = window.setTimeout(() => setBump(false), 260);
    return () => window.clearTimeout(id);
  }, [live.combo]);
  // One decimal on the chip and the popover's title ("×1.7"); the Total line keeps two.
  const label = formatMultiplier(Math.round(live.shown * 10) / 10);

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('gold.mult.aria', { mult: label })}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="gold-multiplier-chip"
        data-combo={live.combo}
        className={clsx(
          'inline-flex shrink-0 items-center border-2 border-text-primary bg-[#FDEBDD] font-mono font-bold tabular-nums text-[#1A1A1A] shadow-[2px_2px_0_rgb(var(--text-primary))] transition-transform duration-200 hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0_rgb(var(--text-primary))]',
          large ? 'h-11 gap-2 px-3 text-lg' : 'gap-1 px-1.5 py-0.5 text-xs',
          bump && 'scale-110',
          className,
        )}
      >
        <PixelFlameIcon className={large ? 'h-[22px] w-[18px]' : compact ? 'h-3.5 w-3' : 'h-4 w-3.5'} />
        <span data-testid="gold-multiplier-value">{label}</span>
      </button>
      {open && <GoldMultiplierPanel anchor={btn.current} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Ten pips: the combo (of 10) or the streak (of 10 days). */
function Pips({ n, of, testId }: { n: number; of: number; testId: string }) {
  return (
    <div className="flex gap-1" data-testid={testId} data-filled={Math.min(n, of)}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={clsx('h-3.5 w-[22px] border-2 border-text-primary', i < n ? 'bg-[#F2711C]' : 'bg-surface')} />
      ))}
    </div>
  );
}

function Line({ label, value, bold = false, testId }: { label: string; value: string; bold?: boolean; testId?: string }) {
  return (
    <div className={clsx('flex items-center justify-between gap-3 text-sm text-text-primary', bold && 'font-bold')} data-testid={testId}>
      <span className="truncate whitespace-nowrap">{label}</span>
      <span className="shrink-0 whitespace-nowrap font-mono font-bold tabular-nums">{value}</span>
    </div>
  );
}

/** The breakdown (mockup "×1.7 on every coin today"). */
export function GoldMultiplierPanel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const t = useT();
  const live = useLiveMultiplier();
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom?: number; top?: number } | null>(null);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);

  useLayoutEffect(() => {
    const place = () => {
      const isWide = window.innerWidth >= 1024;
      setWide(isWide);
      const r = anchor?.getBoundingClientRect();
      if (!isWide || !r) return setPos(null);
      // A chip high on the page (the journey HUD): under it, its right edge level with the chip.
      if (r.top < window.innerHeight / 2) return setPos({ left: Math.max(8, Math.min(r.right - 352, window.innerWidth - 360)), top: r.bottom + 8 });
      // Beside the sidebar, its foot level with the chip.
      setPos({ left: Math.min(r.right + 12, window.innerWidth - 376), bottom: Math.max(8, window.innerHeight - r.bottom - 8) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const down = (e: MouseEvent) => {
      const el = e.target as Node;
      if (panel.current?.contains(el) || anchor?.contains(el)) return;
      onClose();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('mousedown', down);
    panel.current?.focus();
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('mousedown', down);
    };
  }, [anchor, onClose]);

  const capped = live.parts.gear + live.parts.streak + live.parts.combo > MAX_TOTAL_BONUS;
  const body = (
    <div
      ref={panel}
      role="dialog"
      aria-label={t('gold.mult.title', { mult: formatMultiplier(Math.round(live.shown * 10) / 10) })}
      tabIndex={-1}
      data-testid="gold-multiplier-panel"
      className={clsx(
        'flex flex-col gap-3 border-2 border-text-primary bg-surface p-[18px] text-text-primary shadow-[3px_3px_0_rgb(var(--text-primary))] outline-none',
        wide ? 'fixed z-[80] w-[22rem]' : 'w-full max-w-md',
      )}
      style={wide && pos ? { left: pos.left, bottom: pos.bottom, top: pos.top } : undefined}
    >
      <div className="flex items-center gap-2.5">
        <PixelFlameIcon className="h-[27px] w-[22px] shrink-0" />
        <h2 className="heading-md whitespace-nowrap" data-testid="gold-multiplier-title">
          {t('gold.mult.title', { mult: formatMultiplier(Math.round(live.shown * 10) / 10) })}
        </h2>
      </div>
      <Line label={t('gold.mult.gear')} value={plusPct(live.parts.gear)} testId="gold-mult-gear" />
      <Line label={t('gold.mult.streak', { count: live.streakDays })} value={plusPct(live.parts.streak)} testId="gold-mult-streak" />
      <Line label={t('gold.mult.combo', { count: live.combo })} value={plusPct(live.parts.combo)} testId="gold-mult-combo" />
      <div className="border-t-2 border-text-primary" />
      <Line
        label={t('gold.mult.total')}
        value={formatMultiplier(live.free)}
        bold
        testId={capped ? 'gold-mult-total-capped' : 'gold-mult-total'}
      />
      <Line label={t('gold.mult.baron')} value={formatMultiplier(live.baronMultiplier)} testId="gold-mult-baron" />
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">{t('gold.mult.comboMeter', { count: Math.min(live.combo, COMBO_METER) })}</span>
        <Pips n={live.combo} of={COMBO_METER} testId="gold-mult-combo-pips" />
        <span className="whitespace-nowrap font-mono text-xs uppercase">{t('gold.mult.comboLadder')}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">{t('gold.mult.streakMeter', { count: Math.min(live.streakDays, STREAK_BONUS_DAYS) })}</span>
        <Pips n={live.streakDays} of={STREAK_BONUS_DAYS} testId="gold-mult-streak-pips" />
        <span className="whitespace-nowrap font-mono text-xs uppercase">{t('gold.mult.streakLadder')}</span>
      </div>
      {!wide && (
        <button type="button" className="btn-outline mt-1" onClick={onClose}>
          {t('gold.ok')}
        </button>
      )}
    </div>
  );
  if (wide) return body;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-text-primary/40 p-3" data-testid="gold-multiplier-sheet">
      {body}
    </div>
  );
}
