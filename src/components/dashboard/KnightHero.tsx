import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useJourney } from '../../hooks/useJourney';
import { levelsOf, shownItemIds } from '../../lib/equipment';
import { cheapestJump, jumpOptions, mapById } from '../../lib/journey';
import { RANKS } from '../../lib/ranks';
import { useT } from '../../i18n/useT';
import { GoldChip } from '../gold/GoldChip';
import { GoldMultiplierChip } from '../gold/GoldMultiplierChip';
import { PixelKnight, RankBadge } from '../journey/pixels';
import { useRankSummary } from '../journey/JourneyHud';
import { GoalLine } from '../today/GoalLine';
import { Skeleton } from '../Skeleton';
import { ARMORY_HREF } from '../SidebarNav';

/**
 * The top of the dashboard (B2, 2027-01-01): the player's knight in the gear
 * it wears, the greeting, the rank with its bar and what the next one needs,
 * the gold and today's multiplier, the rating goal, and the two doors into
 * the game (Journey, Armory). Borrowed from a game's character screen, drawn
 * in the app's own look: ink frame, offset shadow, pixel art on parchment.
 */
export function KnightHero({ greeting }: { greeting: string }) {
  const t = useT();
  const { user } = useAuth();
  const { data: s } = useJourney();
  const { r, name, toNext, isPending } = useRankSummary();
  const worn = useMemo(() => shownItemIds(s?.items ?? [], s?.hiddenSlots ?? []), [s?.items, s?.hiddenSlots]);
  const levels = useMemo(() => levelsOf(s?.items ?? []), [s?.items]);

  // "40 gold to your next jump" while a jump is out of reach (a reachable one is a notice below).
  const jumpLine = useMemo(() => {
    if (!s || s.firstJump) return null;
    const m = s.maps.find((x) => x.id === s.currentMap);
    const map = mapById(s.currentMap);
    if (!m || !map) return null;
    const next = cheapestJump(jumpOptions(map, m, { gold: s.gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: false }));
    return next && next.kind === 'short' ? t('journey.nextJump', { count: next.cost - s.gold }) : null;
  }, [s, t]);

  return (
    <section
      className="flex min-w-0 items-start gap-3 border-2 border-text-primary bg-surface p-3 shadow-card sm:gap-4 sm:p-4"
      data-testid="knight-hero"
      data-tour="knight"
    >
      <Link
        to={ARMORY_HREF}
        className="block w-24 shrink-0 border-2 border-text-primary bg-[#EFE4C8] shadow-card transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-card-hover sm:w-32 lg:w-40"
        aria-label={t('nav.yourKnight')}
        data-testid="knight-hero-knight"
      >
        <PixelKnight equipped={worn} levels={levels} className="block aspect-square h-auto w-full" title={t('nav.yourKnight')} />
      </Link>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-text-primary sm:text-2xl lg:text-xl xl:text-2xl" data-testid="dash-greeting">
          {greeting}
        </h1>

        <div className="flex min-w-0 items-center gap-2" data-testid="knight-hero-rank">
          <RankBadge rank={r.number} className="h-9 w-9 shrink-0" />
          {isPending ? (
            <Skeleton className="h-9 flex-1" />
          ) : (
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-bold text-text-primary" data-testid="knight-hero-rank-name">
                  {name}
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-text-primary">
                  {r.renown > 0 ? `★${r.renown}` : t('journey.hud.rankOf', { n: r.number, total: RANKS.length })}
                </span>
              </div>
              <div className="h-2.5 border-2 border-text-primary bg-bg" aria-hidden="true">
                <div className="h-full bg-gold-dark" style={{ width: `${Math.round(r.fraction * 100)}%` }} />
              </div>
              <span className="truncate font-mono text-[11px] text-text-primary" data-testid="knight-hero-next">
                {toNext}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Phones have the gold and the multiplier in the app header right above (like the journey's HUD). */}
          <Link
            to={ARMORY_HREF}
            className="hidden h-9 items-center border-2 border-gold-dark bg-gold-light/25 px-2.5 hover:bg-gold-light/40 lg:inline-flex"
            aria-label={t('nav.goldArmory')}
            data-testid="knight-hero-gold"
          >
            <GoldChip className="gap-1.5 font-bold" />
          </Link>
          {!user?.isGuest && <GoldMultiplierChip className="hidden lg:inline-flex" />}
          {jumpLine && (
            <span className="text-xs font-semibold text-text-primary" data-testid="knight-hero-jump">
              {jumpLine}
            </span>
          )}
        </div>

        <GoalLine className="text-sm" />

        <div className="flex flex-wrap gap-2 pt-0.5">
          <Link to="/journey" className="btn-outline !h-9 !px-3 text-xs" data-testid="knight-hero-journey">
            {t('nav.journey')}
          </Link>
          <Link to={ARMORY_HREF} className="btn-outline !h-9 !px-3 text-xs" data-testid="knight-hero-armory">
            {t('journey.tab.armory')}
          </Link>
        </div>
      </div>
    </section>
  );
}
