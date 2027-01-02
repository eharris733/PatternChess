import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useJourney } from '../../hooks/useJourney';
import { cheapestJump, jumpOptions, mapById } from '../../lib/journey';
import { levelsOf, shownItemIds } from '../../lib/equipment';
import { useT } from '../../i18n/useT';
import { PixelKnight } from './pixels';

/**
 * One line that points at the journey: "Make your first jump: it's free",
 * "N gold to your next jump" or "You can jump now", with the knight in its
 * gear. On the complete screen and the dashboard.
 */
export function JourneyNudge({ className }: { className?: string }) {
  const t = useT();
  const { data: s } = useJourney();
  const line = useMemo(() => {
    if (!s) return null;
    const m = s.maps.find((x) => x.id === s.currentMap);
    const map = mapById(s.currentMap);
    if (!m || !map) return null;
    if (s.firstJump) return t('journey.firstJump');
    const next = cheapestJump(jumpOptions(map, m, { gold: s.gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: false }));
    if (!next) return null;
    return next.kind === 'short' ? t('journey.nextJump', { count: next.cost - s.gold }) : t('journey.nextJumpReady');
  }, [s, t]);
  if (!s || !line) return null;
  const worn = shownItemIds(s.items, s.hiddenSlots);
  return (
    <Link
      to="/journey"
      className={['flex items-center gap-3 border-2 border-text-primary bg-surface p-2 shadow-card transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-card-hover', className].filter(Boolean).join(' ')}
      data-testid="journey-nudge"
    >
      <div className="h-12 w-12 shrink-0 border-2 border-text-primary bg-[#EFE4C8]">
        <PixelKnight equipped={worn} levels={levelsOf(s.items)} className="h-full w-full" />
      </div>
      <span className="flex-1 text-sm font-semibold text-text-primary">{line}</span>
      <span className="btn-ghost !h-9">{t('nav.journey')}</span>
    </Link>
  );
}
