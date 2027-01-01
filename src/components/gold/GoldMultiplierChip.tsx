import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useGoldStore } from '../../state/goldStore';
import { useGoldMultiplier } from '../../hooks/useGoldMultiplier';
import { useMyLook } from '../../hooks/useMyLook';
import {
  BARON_MULTIPLIER,
  COMBO_METER,
  STREAK_BONUS_DAYS,
  comboBonus,
  formatMultiplier,
  goldMultiplier,
  nextComboRung,
  streakBonus,
} from '../../lib/gold';
import { allGoldBonus, goldBonusFor, itemById, type PerkKind } from '../../lib/equipment';
import { openSupporterUnlock } from '../../state/supporterUnlockStore';
import { PixelFlameIcon } from '../icons/PixelFlameIcon';
import { CoinIcon } from '../icons/CoinIcon';
import { ItemIcon } from '../journey/pixels';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

/** Gear perks that raise gold, in the order the Items card lists them. */
const GOLD_PERKS: readonly PerkKind[] = ['all', 'positions', 'openings', 'endgames', 'mastery', 'rent'];

/**
 * Today's multiplier, by what each part applies to (src/lib/gold.ts):
 * - `allGold`: what every multiplied payout gets — gear's 'all' perk plus the
 *   streak (a Baron's includes the double). The chip shows this one.
 * - the combo raises drill solves only, so it stays its own number;
 * - gear's per-kind perks (positions, openings, …) raise only that kind.
 */
export function useLiveMultiplier() {
  useGoldMultiplier();
  const mult = useGoldStore((s) => s.mult);
  const combo = useGoldStore((s) => s.combo);
  const baron = useGoldStore((s) => s.baron);
  const perks = mult.perks;
  const gearAll = perks ? allGoldBonus(perks) : 0;
  const streak = mult.streakBonus;
  const always = { gear: gearAll, streak };
  return {
    perks,
    gearAll,
    streak,
    streakDays: mult.streakDays,
    streakToday: mult.streakToday ?? true,
    combo,
    comboBonus: comboBonus(combo),
    baron,
    /** On all you earn, without the Baron double. */
    allGold: goldMultiplier(always, false),
    /** On all you earn, as this player gets it. */
    shown: goldMultiplier(always, baron),
    /** What a solved position pays before any combo (the journey's estimate). */
    positionRate: goldMultiplier({ gear: perks ? goldBonusFor('position', perks) : 0, streak }, baron),
  };
}

const plusPct = (f: number) => `+${Math.round(f * 100)}%`;

const reducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The flame chip beside the gold counter: "×1.2", what every coin you earn is
 * worth today (gear on all gold + the streak; a Baron's includes the double).
 * The combo is drill-only, so it shows on the coin pop and in the panel, not
 * here. Tapping opens the panel: a popover beside the sidebar on a wide
 * screen, a bottom sheet on a phone. `rail` stacks the icon over the number
 * for the collapsed sidebar.
 */
export function GoldMultiplierChip({ className, compact = false, large = false, rail = false }: { className?: string; compact?: boolean; large?: boolean; rail?: boolean }) {
  const t = useT();
  const live = useLiveMultiplier();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const [bump, setBump] = useState(false);
  const label = formatMultiplier(live.shown);
  const last = useRef(label);
  useEffect(() => {
    if (label === last.current) return;
    last.current = label;
    if (reducedMotion()) return;
    setBump(true);
    const id = window.setTimeout(() => setBump(false), 260);
    return () => window.clearTimeout(id);
  }, [label]);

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
          'inline-flex shrink-0 items-center border-2 border-text-primary bg-[#FDEBDD] font-mono font-bold tabular-nums text-[#1A1A1A] transition-transform duration-200',
          rail
            ? 'w-full flex-col justify-center gap-0.5 py-1 text-[10px] leading-none'
            : 'shadow-[2px_2px_0_rgb(var(--text-primary))] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0_rgb(var(--text-primary))]',
          !rail && (large ? 'h-11 gap-2 px-3 text-lg' : 'gap-1 px-1.5 py-0.5 text-xs'),
          bump && 'scale-110',
          className,
        )}
      >
        <PixelFlameIcon className={large ? 'h-[22px] w-[18px]' : rail ? 'h-3.5 w-3' : compact ? 'h-3.5 w-3' : 'h-4 w-3.5'} />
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
        <span key={i} className={clsx('h-3 w-[22px] border-2 border-text-primary', i < n ? 'bg-[#F2711C]' : 'bg-surface')} />
      ))}
    </div>
  );
}

/** One part of the multiplier: a titled card with its value at the right. */
function Part({ icon, title, value, extra, testId, children }: { icon: ReactNode; title: string; value: string; extra?: ReactNode; testId: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-2 border-text-primary bg-bg px-3 py-2" data-testid={testId}>
      <div className="flex items-center gap-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">{icon}</span>
        <span className="min-w-0 flex-1 truncate whitespace-nowrap text-sm font-semibold">{title}</span>
        {extra}
        <span className="shrink-0 whitespace-nowrap font-mono text-sm font-bold tabular-nums" data-testid={`${testId}-value`}>
          {value}
        </span>
      </div>
      {children}
    </section>
  );
}

const line = 'truncate whitespace-nowrap text-xs text-text-primary';

/** The panel (mockup "Gold multiplier", round 3): Items, Streak, Combo, then the Baron row. */
export function GoldMultiplierPanel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const t = useT();
  const live = useLiveMultiplier();
  const look = useMyLook();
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

  const title = t('gold.mult.title', { mult: formatMultiplier(live.shown) });
  const perks = GOLD_PERKS.flatMap((k) => {
    const v = live.perks?.[k] ?? 0;
    return v > 0 ? [{ kind: k, pct: Math.round(v) }] : [];
  });
  const goldItems = (look.data ?? []).filter((id) => {
    const it = itemById(id);
    return it && GOLD_PERKS.includes(it.perk);
  });
  const days = Math.min(live.streakDays, STREAK_BONUS_DAYS);
  const tomorrow = streakBonus(days + 1);
  const next = nextComboRung(live.combo);

  const body = (
    <div
      ref={panel}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      data-testid="gold-multiplier-panel"
      className={clsx(
        'flex flex-col gap-2.5 border-2 border-text-primary bg-surface p-4 text-text-primary shadow-[3px_3px_0_rgb(var(--text-primary))] outline-none',
        wide ? 'fixed z-[80] w-[22rem]' : 'w-full max-w-md',
      )}
      style={wide && pos ? { left: pos.left, bottom: pos.bottom, top: pos.top } : undefined}
    >
      <div className="flex items-center gap-2.5">
        <PixelFlameIcon className="h-[27px] w-[22px] shrink-0" />
        <h2 className="heading-md truncate whitespace-nowrap" data-testid="gold-multiplier-title">
          {title}
        </h2>
      </div>

      <Part
        icon={<ItemsGlyph />}
        title={t('gold.mult.items')}
        // Only 'all' gear raises every coin; per-kind gear shows as its chips below, never as "+0%".
        value={live.gearAll > 0 || perks.length === 0 ? plusPct(live.gearAll) : ''}
        testId="gold-mult-items"
        extra={
          goldItems.length > 0 && (
            <span className="flex shrink-0 items-center gap-1" data-testid="gold-mult-items-icons">
              {goldItems.slice(0, 4).map((id) => (
                <span key={id} className="block h-6 w-6 border border-text-primary bg-surface p-px">
                  <ItemIcon itemId={id} className="h-full w-full" />
                </span>
              ))}
            </span>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-1" data-testid="gold-mult-perks">
          {perks.length === 0 ? (
            <span className={line}>{t('gold.mult.noGear')}</span>
          ) : (
            perks.map((p) => (
              <span key={p.kind} className="shrink-0 whitespace-nowrap border border-text-primary px-1 font-mono text-[11px] font-bold tabular-nums">
                {t(`gold.mult.perk.${p.kind}` as MessageKey, { pct: p.pct })}
              </span>
            ))
          )}
        </div>
        <Link
          to="/journey?tab=armory"
          onClick={onClose}
          className="btn-outline h-8 justify-center whitespace-nowrap text-xs"
          data-testid="gold-mult-items-link"
        >
          {t('gold.mult.findGear')}
        </Link>
      </Part>

      <Part
        icon={<PixelFlameIcon className="h-[18px] w-[15px]" />}
        title={t('gold.mult.streak', { count: live.streakDays })}
        value={plusPct(live.streak)}
        testId="gold-mult-streak"
      >
        <Pips n={days} of={STREAK_BONUS_DAYS} testId="gold-mult-streak-pips" />
        <span className={line}>{t('gold.mult.streakRule')}</span>
        <span className={clsx(line, 'font-semibold')} data-testid="gold-mult-streak-next">
          {days >= STREAK_BONUS_DAYS
            ? t('gold.mult.streakFull')
            : t(live.streakToday ? 'gold.mult.streakTomorrow' : 'gold.mult.streakToday', { pct: plusPct(tomorrow) })}
        </span>
      </Part>

      <Part
        icon={<ComboGlyph />}
        title={t('gold.mult.combo')}
        value={plusPct(live.comboBonus)}
        testId="gold-mult-combo"
      >
        <Pips n={live.combo} of={COMBO_METER} testId="gold-mult-combo-pips" />
        <span className={line}>{t('gold.mult.comboRule')}</span>
        <span className={clsx(line, 'font-semibold')} data-testid="gold-mult-combo-next">
          {next ? t('gold.mult.comboNext', { count: next.more, pct: plusPct(next.bonus) }) : t('gold.mult.comboTop')}
        </span>
      </Part>

      {live.baron ? (
        <div className="flex h-10 items-center gap-2 border-2 border-gold-dark bg-gold-light/25 px-3 text-sm font-semibold" data-testid="gold-mult-baron">
          <CoinIcon className="h-4 w-4 shrink-0" />
          <span className="truncate whitespace-nowrap">{t('gold.mult.baronIncluded', { mult: formatMultiplier(BARON_MULTIPLIER) })}</span>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 border-2 border-gold-dark bg-gold-light/25 py-1.5 pl-2 pr-1.5" data-testid="gold-mult-baron">
          <CoinIcon className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate whitespace-nowrap text-[13px] font-semibold" data-testid="gold-mult-baron-line">
            {t('gold.mult.baronLine', { mult: formatMultiplier(live.allGold * BARON_MULTIPLIER) })}
          </span>
          <button
            type="button"
            className="btn-primary h-8 shrink-0 whitespace-nowrap !px-2 text-[11px]"
            data-testid="gold-mult-baron-cta"
            onClick={() => {
              onClose();
              openSupporterUnlock({ item: t('gold.tally.baronItem') });
            }}
          >
            {t('gold.mult.baronCta')}
          </button>
        </div>
      )}

      {!wide && (
        <button type="button" className="btn-outline h-10" onClick={onClose}>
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

/** A pixel helm: the Items card's mark. */
function ItemsGlyph() {
  return (
    <svg viewBox="0 0 10 10" shapeRendering="crispEdges" className="h-[18px] w-[18px]" aria-hidden="true">
      <rect x="2" y="1" width="6" height="1" fill="#1A1A1A" />
      <rect x="1" y="2" width="8" height="5" fill="#1A1A1A" />
      <rect x="2" y="2" width="6" height="4" fill="#A9B4BE" />
      <rect x="2" y="4" width="6" height="1" fill="#1A1A1A" />
      <rect x="4" y="5" width="2" height="3" fill="#1A1A1A" />
      <rect x="2" y="7" width="1" height="2" fill="#1A1A1A" />
      <rect x="7" y="7" width="1" height="2" fill="#1A1A1A" />
      <rect x="4" y="0" width="2" height="1" fill="#C8242E" />
    </svg>
  );
}

/** Three pixel chevrons: a run of solves. */
function ComboGlyph() {
  return (
    <svg viewBox="0 0 10 10" shapeRendering="crispEdges" className="h-[18px] w-[18px]" aria-hidden="true">
      {[0, 3, 6].map((x) => (
        <g key={x} fill={x === 6 ? '#F2711C' : '#1A1A1A'}>
          <rect x={x} y="2" width="1" height="1" />
          <rect x={x + 1} y="3" width="1" height="1" />
          <rect x={x + 2} y="4" width="1" height="2" />
          <rect x={x + 1} y="6" width="1" height="1" />
          <rect x={x} y="7" width="1" height="1" />
        </g>
      ))}
    </svg>
  );
}
