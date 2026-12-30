import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { RANKS, rankFor, rankId, withRenown, type RankProgress } from '../../lib/ranks';
import { Skeleton } from '../Skeleton';
import { useT, type Translator } from '../../i18n/useT';

/** "120 more positions · 3 more days trained" toward the next rank (empty once both are met). */
export function rankNeeds(t: Translator, r: RankProgress): string {
  const parts: string[] = [];
  if (r.positionsToNext > 0) parts.push(t('rank.needPositions', { count: r.positionsToNext }));
  if (r.daysToNext > 0) parts.push(t('rank.needDays', { count: r.daysToNext }));
  return parts.join(' · ');
}

interface RankBadgeProps {
  variant?: 'compact' | 'full';
}

/** The player's knight rank (src/lib/ranks.ts) from lifetime positions and days trained. */
export function RankBadge({ variant = 'full' }: RankBadgeProps) {
  const t = useT();
  const totals = useTrainingTotals();
  const progress = rankFor(totals.data ?? { positions: 0, activeDays: 0 });
  const name = withRenown(t.label('rank', rankId(progress.current), progress.current.name), progress.renown);
  const nextName = progress.next ? t.label('rank', rankId(progress.next), progress.next.name) : null;

  if (variant === 'compact') {
    if (totals.isPending) {
      return (
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-none border-2 border-text-primary bg-surface">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-20" />
        </div>
      );
    }
    return (
      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-none border-2 border-text-primary bg-surface">
        <span className="font-semibold text-xs text-gold-dark">{name}</span>
        <span className="text-xs text-text-primary tabular-nums">{t('rank.of', { n: progress.number, total: RANKS.length })}</span>
      </div>
    );
  }

  if (totals.isPending) {
    return (
      <section className="card flex flex-col gap-3" aria-busy="true">
        <header className="flex items-baseline justify-between">
          <span className="label">{t('rank.label')}</span>
          <Skeleton className="h-3 w-24" />
        </header>
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-2 w-full rounded-full" />
      </section>
    );
  }

  return (
    <section className="card flex flex-col gap-3" data-testid="rank-badge">
      <header className="flex items-baseline justify-between">
        <span className="label">{t('rank.label')}</span>
        <span className="font-mono text-xs text-text-primary tabular-nums">{t('rank.of', { n: progress.number, total: RANKS.length })}</span>
      </header>
      <p className="heading-lg text-gold-dark" data-testid="rank-name">
        {name}
      </p>
      <div className="h-2 rounded-none bg-text-primary/10 overflow-hidden border border-text-primary/20">
        <div
          className="h-full bg-gold-dark transition-[width] duration-300"
          style={{ width: `${Math.min(100, Math.round(progress.fraction * 100))}%` }}
        />
      </div>
      <p className="text-sm text-text-primary">
        {nextName ? `${t('rank.next', { name: nextName })} · ${rankNeeds(t, progress)}` : t('rank.toRenown', { count: progress.positionsToRenown, star: progress.renown + 1 })}
      </p>
    </section>
  );
}
