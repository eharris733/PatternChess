import type { OpeningPick } from '../../lib/openingPicks';
import { formatOpeningDisplay } from '../../chess/openingNames';
import { SideSwatch } from '../openings/OpeningCard';
import { useT } from '../../i18n/useT';

export function openingFamilyName(family: string): string {
  return formatOpeningDisplay({ name: family, eco: null }) ?? family;
}

/**
 * "Which opening?" after an openings session: every opening with positions to
 * drill, most played first, with the one just played marked.
 */
export function OpeningPicker({
  picks,
  justPlayed,
  onPick,
  onBack,
}: {
  picks: readonly OpeningPick[];
  justPlayed: string | null;
  onPick: (pick: OpeningPick) => void;
  onBack: () => void;
}) {
  const t = useT();
  return (
    <div className="max-w-md mx-auto card flex flex-col gap-4" data-testid="opening-picker">
      <h1 className="heading-lg">{t('train.complete.whichOpening')}</h1>
      <ul className="flex flex-col gap-2">
        {picks.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 border-2 border-text-primary/20 bg-surface px-3 py-2 text-left hover:bg-accent/10"
              onClick={() => onPick(p)}
              data-testid="opening-pick"
              data-key={p.key}
            >
              <SideSwatch color={p.color} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-text-primary">{openingFamilyName(p.family)}</span>
                <span className="block text-sm text-text-primary">
                  {[
                    t(p.color === 'white' ? 'common.white' : 'common.black'),
                    p.games > 0 ? t('common.games', { count: p.games }) : null,
                    p.wonPct != null ? t('openings.won', { pct: String(p.wonPct) }) : null,
                    t('common.positions', { count: p.drills }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {p.key === justPlayed && (
                <span className="shrink-0 font-mono text-xs font-bold text-gold-dark">{t('train.complete.justPlayed')}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="self-center text-sm text-text-primary underline underline-offset-2" onClick={onBack}>
        {t('common.back')}
      </button>
    </div>
  );
}
