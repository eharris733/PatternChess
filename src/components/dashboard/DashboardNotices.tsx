import clsx from 'clsx';
import { useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DailyPlan } from '../../hooks/useDailyPlan';
import { useJourney } from '../../hooks/useJourney';
import { useAchievementCollect } from '../../hooks/useAchievementCollect';
import { useNewArmoryItems } from '../../hooks/useNewArmoryItems';
import { useQuotaGuard } from '../../hooks/useDailyQuota';
import { usePlanStepStart } from '../../hooks/usePlanStepStart';
import { useRentWaitingText } from '../insights/RentWaitingLine';
import { cheapestJump, jumpOptions, mapById } from '../../lib/journey';
import { itemById } from '../../lib/equipment';
import { ACHIEVEMENTS } from '../../lib/achievements';
import { useT } from '../../i18n/useT';
import { CoinIcon } from '../icons/CoinIcon';
import { TrophyIcon } from '../icons/TrophyIcon';
import { ItemIcon, StartFlag } from '../journey/pixels';
import { CollectBadge } from '../achievements/CollectBadge';
import { ARMORY_HREF } from '../SidebarNav';

const TITLE = new Map(ACHIEVEMENTS.map((a) => [a.id, a.title]));
const achievementTitle = (id: string) => TITLE.get(id) ?? id;

interface Notice {
  id: 'achievements' | 'rent' | 'jump' | 'armory';
  icon: ReactNode;
  text: ReactNode;
  action: ReactNode;
  onAction: () => void;
  busy?: boolean;
  /** The one that pays now gets the gold button. */
  primary?: boolean;
}

/**
 * What's waiting (B2, 2027-01-01): one box per thing the player can act on
 * right now, each with one button. Achievements to collect, estate rent
 * (paid on a day you train), a jump you can make, gear you haven't looked at.
 * Nothing waiting: nothing rendered (no empty frame, no gap).
 */
export function DashboardNotices({ plan, className }: { plan: DailyPlan; className?: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { data: s } = useJourney();
  const purses = useAchievementCollect();
  const { newIds } = useNewArmoryItems();
  const { guard } = useQuotaGuard();
  const startStep = usePlanStepStart(plan);
  const rent = useRentWaitingText(plan.today, plan.drillsToday > 0);

  const jump = useMemo(() => {
    if (!s) return null;
    const m = s.maps.find((x) => x.id === s.currentMap);
    const map = mapById(s.currentMap);
    if (!m || !map) return null;
    if (s.firstJump) return t('journey.firstJump');
    const next = cheapestJump(jumpOptions(map, m, { gold: s.gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: false }));
    return next && next.kind !== 'short' ? t('journey.nextJumpReady') : null;
  }, [s, t]);

  const notices: Notice[] = [];

  if (purses.count > 0) {
    const first = purses.ready[0];
    notices.push({
      id: 'achievements',
      primary: true,
      icon: (
        <span className="relative">
          <TrophyIcon className="h-6 w-6 text-gold-dark" />
          <CollectBadge count={purses.count} className="absolute -right-4 -top-3 !h-4 !min-w-[1rem] !text-[10px]" />
        </span>
      ),
      text:
        purses.count === 1
          ? t('notice.achievement.one', { name: achievementTitle(first.id) })
          : t('ach.ready.title', { count: purses.count }),
      action: (
        <>
          <CoinIcon className="h-4 w-4" />
          {t('ach.collectGold', { gold: String(purses.readyGold) })}
        </>
      ),
      busy: purses.collecting.size > 0,
      onAction: () => void purses.collectAll(),
    });
  }

  if (rent) {
    notices.push({
      id: 'rent',
      icon: <CoinIcon className="h-6 w-6" />,
      text: <span data-testid="plan-rent">{rent}</span>,
      action: t('notice.rent.go'),
      onAction: () => {
        if (guard('positions')) startStep('train');
      },
    });
  }

  if (jump) {
    notices.push({
      id: 'jump',
      icon: <StartFlag className="h-7 w-7" />,
      text: jump,
      action: t('notice.jump.go'),
      onAction: () => navigate('/journey'),
    });
  }

  const fresh = newIds.map((id) => itemById(id)).filter((i): i is NonNullable<typeof i> => !!i);
  if (fresh.length > 0) {
    notices.push({
      id: 'armory',
      icon: <ItemIcon itemId={fresh[0].id} className="h-7 w-7" />,
      text: fresh.length === 1 ? t('notice.armory.one', { item: fresh[0].name }) : t('notice.armory.many', { count: fresh.length }),
      action: t('notice.armory.go'),
      onAction: () => navigate(ARMORY_HREF),
    });
  }

  if (notices.length === 0) return null;
  return (
    <section className={clsx('grid grid-cols-1 gap-3 md:grid-cols-2', className)} aria-label={t('notice.title')} data-testid="dash-notices">
      {notices.map((n) => (
        <div
          key={n.id}
          className="flex items-center gap-3 border-2 border-text-primary bg-surface py-2 pl-2 pr-2.5 shadow-card"
          data-testid={`notice-${n.id}`}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-text-primary bg-[#EFE4C8] text-[#1C1612]">
            {n.icon}
          </span>
          <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-text-primary">{n.text}</span>
          <button
            type="button"
            className={n.primary ? 'btn-primary !h-9 shrink-0 gap-1.5 !px-3 text-xs' : 'btn-outline !h-9 shrink-0 !px-3 text-xs'}
            disabled={n.busy}
            onClick={n.onAction}
            data-testid={`notice-${n.id}-go`}
          >
            {n.action}
          </button>
        </div>
      ))}
    </section>
  );
}
