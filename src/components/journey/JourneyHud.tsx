import { forwardRef } from 'react';
import { useNewArmoryItems } from '../../hooks/useNewArmoryItems';
import clsx from 'clsx';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { RANKS, rankFor, rankId } from '../../lib/ranks';
import { GoldChip } from '../gold/GoldChip';
import { GoldMultiplierChip } from '../gold/GoldMultiplierChip';
import { RankBadge } from './pixels';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

export type JourneyView = 'map' | 'armory' | 'estates';
export const JOURNEY_VIEWS: readonly JourneyView[] = ['map', 'armory', 'estates'];

interface Props {
  view: JourneyView;
  onView: (v: JourneyView) => void;
  /** Estates held, shown on the Estates tab. */
  estates: number;
}

/**
 * The bar across the top of /journey (mockups Journey + Armory): the rank
 * (badge, name, "N / 12", progress, "N positions to <next>"), the view switch
 * (Map | Armory | Estates) and, on a wide screen, the flame multiplier chip
 * and the gold counter (phones have both in the app header already).
 * `ref` is the Armory tab, which the tour points at.
 */
/** The knight's rank as the HUD and the dashboard's knight card show it: name, progress and what the next one needs. */
export function useRankSummary() {
  const t = useT();
  const totals = useTrainingTotals();
  const r = rankFor(totals.data ?? { positions: 0, activeDays: 0 });
  const name = t.label('rank', rankId(r.current), r.current.name);
  const nextName = r.next ? t.label('rank', rankId(r.next), r.next.name) : null;
  const toNext = !nextName
    ? t('rank.toRenown', { count: r.positionsToRenown, star: r.renown + 1 })
    : r.positionsToNext > 0
      ? t('journey.hud.toNext', { count: r.positionsToNext, name: nextName })
      : r.daysToNext > 0
        ? t('journey.hud.daysToNext', { count: r.daysToNext, name: nextName })
        : t('journey.hud.almost', { name: nextName });
  return { r, name, toNext, isPending: totals.isPending };
}

export const JourneyHud = forwardRef<HTMLButtonElement, Props>(function JourneyHud({ view, onView, estates }, armoryRef) {
  const t = useT();
  const { r, name, toNext } = useRankSummary();
  const newGear = useNewArmoryItems().newIds.length;

  return (
    <header
      className="grid grid-cols-1 items-center gap-3 border-2 border-text-primary bg-surface px-3 py-2.5 shadow-card sm:px-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_auto] lg:gap-5"
      data-testid="journey-hud"
    >
      <div className="flex min-w-0 items-center gap-2.5" data-testid="journey-rank">
        <RankBadge rank={r.number} className="h-11 w-11 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-base font-bold text-text-primary">{name}</span>
            {/* Past the top rank the Renown stars take the "12 / 12" spot, so a long name never hides them. */}
            <span className="shrink-0 font-mono text-xs tabular-nums text-text-primary" data-testid="journey-rank-of">
              {r.renown > 0 ? `★${r.renown}` : t('journey.hud.rankOf', { n: r.number, total: RANKS.length })}
            </span>
          </div>
          <div className="h-2.5 border-2 border-text-primary bg-bg" aria-hidden="true">
            <div className="h-full bg-gold-dark" style={{ width: `${Math.round(r.fraction * 100)}%` }} />
          </div>
          <span className="truncate whitespace-nowrap font-mono text-[11px] text-text-primary" data-testid="journey-rank-next">
            {toNext}
          </span>
        </div>
      </div>

      <nav className="flex min-w-0 justify-center gap-2" role="tablist" aria-label={t('journey.title')}>
        {JOURNEY_VIEWS.map((id) => (
          <button
            key={id}
            ref={id === 'armory' ? armoryRef : undefined}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => onView(id)}
            className={clsx(
              'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-2 border-text-primary px-3 font-mono text-[13px] font-bold uppercase sm:flex-none sm:px-4',
              view === id ? 'bg-text-primary text-bg' : 'bg-surface text-text-primary hover:bg-accent/10',
            )}
            data-testid={`journey-tab-${id}`}
          >
            {t(`journey.tab.${id}` as MessageKey)}
            {id === 'estates' && estates > 0 && <span className="tabular-nums">{estates}</span>}
            {id === 'armory' && newGear > 0 && view !== 'armory' && (
              // New gear unworn and unseen (walkthrough P7).
              <span aria-label={t('nav.journey.newGear')} className="h-2.5 w-2.5 shrink-0 border-2 border-current bg-gold-light" data-testid="journey-tab-armory-new" />
            )}
          </button>
        ))}
      </nav>

      <div className="hidden items-center gap-2.5 lg:flex">
        <GoldMultiplierChip large />
        <span className="inline-flex h-11 items-center border-2 border-gold-dark bg-gold-light/25 px-3.5" data-journey-gold="">
          <GoldChip className="gap-2 !text-lg font-bold [&_svg]:!h-5 [&_svg]:!w-5" />
        </span>
      </div>
    </header>
  );
});
