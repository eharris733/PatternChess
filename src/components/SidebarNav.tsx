import { goldChipClick } from './gold/GoldExplainer';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { greetingName } from '../lib/greetingName';
import { returnPathFor, type TrainingFocus } from '../routes/training/trainingFocus';
import clsx from 'clsx';
import { JourneyNavBadge } from './journey/JourneyNavBadge';
import { useAuth } from '../auth/useAuth';
import { isAdminEmail } from '../auth/admin';
import { SyncIndicator } from './SyncIndicator';
import { StreakBadge } from './insights/StreakBadge';
import { BrandLockup, BrandMark } from './BrandLogo';
import { DashboardIcon } from './icons/DashboardIcon';
import { VaultIcon } from './icons/VaultIcon';
import { TrainIcon } from './icons/TrainIcon';
import { AnalyticsIcon } from './icons/AnalyticsIcon';
import { TrophyIcon } from './icons/TrophyIcon';
import { PodiumIcon } from './icons/PodiumIcon';
import { CollectBadge } from './achievements/CollectBadge';
import { useAchievementCollect } from '../hooks/useAchievementCollect';
import { EndgameIcon } from './icons/EndgameIcon';
import { OpeningIcon } from './icons/OpeningIcon';
import { BishopmanIcon } from './icons/BishopmanIcon';
import { featureVisible, type Feature } from '../lib/features';
import { CourseIcon } from './icons/CourseIcon';
import { AVAILABLE_COURSES } from '../lib/courses';
import { SettingsLink } from './SettingsLink';
import { MyKnightBust } from './knight/KnightBust';
import { CoinIcon } from './icons/CoinIcon';
import { PathIcon } from './icons/PathIcon';
import { GoldChip } from './gold/GoldChip';
import { GoldMultiplierChip } from './gold/GoldMultiplierChip';
import { useTrainingTotals } from '../hooks/useTrainingTotals';
import { rankFor, rankId } from '../lib/ranks';
import { useSupporter } from '../hooks/useSupporter';
import { useQuotaGuard } from '../hooks/useDailyQuota';
import { useT } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';

const NAV_ITEMS = [
  // The dashboard, then the plan's steps (Blunders · Openings · Endgames · Play), then
  // the extras; Vault sits last (2026-12-16 review, item 5).
  { to: '/dashboard', labelKey: 'nav.dashboard' as MessageKey, Icon: DashboardIcon },
  { to: '/training', labelKey: 'nav.train' as MessageKey, Icon: TrainIcon },
  { to: '/openings', labelKey: 'nav.openings' as MessageKey, Icon: OpeningIcon },
  { to: '/endgames', labelKey: 'nav.endgames' as MessageKey, Icon: EndgameIcon },
  { to: '/play', labelKey: 'nav.play' as MessageKey, Icon: BishopmanIcon },
  // Only once a course is live in this build (production: creator permission granted).
  ...(AVAILABLE_COURSES.length > 0 ? [{ to: '/courses', labelKey: 'nav.courses' as MessageKey, Icon: CourseIcon }] : []),
  // The knight's journey: spend training gold on map jumps and gear (2026-12-29).
  { to: '/journey', labelKey: 'nav.journey' as MessageKey, Icon: PathIcon },
  // Achievements you collect (B1, 2027-01-01): the badge counts the ones waiting for Collect.
  { to: '/achievements', labelKey: 'nav.achievements' as MessageKey, Icon: TrophyIcon },
  { to: '/leaderboards', labelKey: 'nav.leaderboards' as MessageKey, Icon: PodiumIcon },
  { to: '/vault', labelKey: 'nav.vault' as MessageKey, Icon: VaultIcon },
];

/** Where the gold chip and the knight row go: the armory (face, gear, the blacksmith). */
export const ARMORY_HREF = '/journey?tab=armory';

const ADMIN_NAV_ITEM = { to: '/analytics', labelKey: 'nav.analytics' as MessageKey, Icon: AnalyticsIcon };

export function SidebarNav({ collapsed, onLogoClick }: { collapsed: boolean; onLogoClick?: () => void }) {
  const { profile, user } = useAuth();
  const { isSupporter } = useSupporter();
  const { guard } = useQuotaGuard();
  const t = useT();
  const location = useLocation();
  // A focused session on /training (an opening or endgame run) belongs to that
  // page, so its item lights up instead of Blunders.
  const owner = location.pathname.startsWith('/training')
    ? returnPathFor((location.state ?? {}) as TrainingFocus)
    : null;
  const ownerItem = owner && NAV_ITEMS.some((i) => i.to === owner) ? owner : null;
  const activeFor = (to: string, routeActive: boolean) =>
    ownerItem ? to === ownerItem : routeActive;
  const released = NAV_ITEMS.filter((item) => {
    const feature = (item as { feature?: Feature }).feature;
    return !feature || featureVisible(feature, user?.email);
  });
  const navItems = isAdminEmail(user?.email) ? [...released, ADMIN_NAV_ITEM] : released;
  const totals = useTrainingTotals();
  const { count: toCollect } = useAchievementCollect();
  const held = rankFor(totals.data ?? { positions: 0, activeDays: 0 });
  // The star sits outside the truncation, so a long rank name never hides it.
  const rankName = totals.data ? t.label('rank', rankId(held.current), held.current.name) : undefined;
  const firstName = greetingName({
    displayName: profile?.displayName,
    fullName: user?.user_metadata?.full_name as string | undefined,
    email: user?.email,
    lichess: profile?.lichessUsername,
    chesscom: profile?.chesscomUsername,
  });

  return (
    // min-h-0 on the nav lets it scroll on a short screen (1280×495): the identity box never gets cut off.
    <div className="flex flex-col h-full min-h-0 py-3">
      {/* The logo opens Today; AppShell's round arrow folds the sidebar. */}
      <Link
        to="/dashboard"
        onClick={onLogoClick}
        className={clsx(
          'mx-2 mb-2 flex shrink-0 items-center rounded-none hover:bg-text-primary/5 transition text-left',
          collapsed ? 'justify-center p-2' : 'px-3 py-2',
        )}
        aria-label="PatternChess"
        data-testid="sidebar-logo"
      >
        {collapsed ? (
          <BrandMark className="h-8 w-8 shrink-0" />
        ) : (
          <BrandLockup size="md" />
        )}
      </Link>

      <nav className="mt-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/dashboard'}
            // Past today's free positions, Blunders opens the same limit sheet as the plan row (2026-12-30 audit).
            onClick={item.to === '/training' ? (e) => !guard('positions') && e.preventDefault() : undefined}
            className={({ isActive: routeActive }) => {
              const isActive = activeFor(item.to, routeActive);
              return clsx(
                'mx-2 flex items-center gap-3 py-2.5 [@media(max-height:600px)]:py-1.5 rounded-none font-mono uppercase tracking-tight text-xs transition-colors',
                collapsed ? 'justify-center px-0' : 'px-3',
                isActive
                  ? 'bg-accent/15 text-text-primary shadow-[inset_3px_0_0_rgb(var(--accent))]'
                  : 'text-text-primary hover:bg-accent/10',
              );
            }}
          >
            {({ isActive: routeActive }) => {
              const isActive = activeFor(item.to, routeActive);
              return (
              <>
                <span className={clsx('relative shrink-0', isActive ? 'text-gold-light' : 'text-text-primary')}>
                  <item.Icon className="h-5 w-5" />
                  {collapsed && item.to === '/achievements' && (
                    <CollectBadge count={toCollect} className="absolute -right-3 -top-2.5 !h-4 !min-w-[1rem] !text-[10px]" testId="nav-achievements-badge" />
                  )}
                  {collapsed && item.to === '/journey' && user && !user.isGuest && <JourneyNavBadge collapsed />}
                </span>
                {!collapsed && <span className="flex-1">{t(item.labelKey)}</span>}
                {!collapsed && item.to === '/achievements' && (
                  <CollectBadge count={toCollect} testId="nav-achievements-badge" />
                )}
                {!collapsed && item.to === '/journey' && user && !user.isGuest && <JourneyNavBadge collapsed={false} />}
              </>
              );
            }}
          </NavLink>
        ))}

      </nav>

      <div className="shrink-0">
        <SyncIndicator collapsed={collapsed} />
      </div>

      {/*
        The identity cluster. Expanded: streak, gold + multiplier, then the
        knight row (bust, name, rank) and the gear. Collapsed (a 56px rail):
        one centred column of icon-over-number chips that fit the rail.
        The gold and the knight open the armory; the gear opens settings.
      */}
      <div
        className={clsx('mb-1 shrink-0 border-2 border-text-primary bg-surface-3 divide-y-2 divide-text-primary/30', collapsed ? 'mx-1' : 'mx-2')}
        data-testid="sidebar-identity"
      >
        <StreakBadge collapsed={collapsed} />
        <div className={clsx('flex items-center', collapsed ? 'flex-col gap-1 px-1 py-1.5' : 'gap-2 pr-2')}>
          <Link
            to={ARMORY_HREF}
            className={clsx('flex min-w-0 items-center hover:bg-accent/10', collapsed ? 'w-full justify-center py-0.5' : 'flex-1 px-3 py-2')}
            aria-label={collapsed ? t('nav.goldArmory') : undefined}
            onClick={goldChipClick(user?.isGuest ? null : user?.id)}
            data-testid="nav-gold"
          >
            <GoldChip compact={collapsed} rail={collapsed} className={collapsed ? undefined : 'w-full gap-2'} />
          </Link>
          {/* Today's multiplier on all you earn (gear + streak) and its breakdown. */}
          {!user?.isGuest && <GoldMultiplierChip compact={collapsed} rail={collapsed} />}
        </div>

        <div className={clsx('flex items-center', collapsed && 'flex-col gap-1 py-1.5')}>
          <Link
            to={ARMORY_HREF}
            aria-label={collapsed ? t('nav.yourKnight') : undefined}
            className={clsx(
              'flex min-w-0 items-center gap-3 rounded-none font-mono uppercase tracking-tight text-xs text-text-primary transition-colors hover:bg-accent/10',
              collapsed ? 'justify-center px-0 py-0.5' : 'flex-1 px-3 py-2.5',
            )}
            data-testid="nav-knight"
          >
            {/* The knight's bust (their face, their gear) replaces the OAuth photo. */}
            <MyKnightBust className="h-8 w-8" />
            {!collapsed && (
              // The knight rank sits under the name (it no longer fits beside the gold and its multiplier).
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{firstName ?? t('nav.you')}</span>
                  {isSupporter && (
                    <span className="shrink-0 text-gold-dark" data-testid="nav-supporter-mark">
                      <CoinIcon className="h-3.5 w-3.5" title={t('nav.supporter')} />
                    </span>
                  )}
                </span>
                {rankName && (
                  <span className="flex min-w-0 whitespace-nowrap font-sans text-[11px] font-semibold normal-case tracking-normal" data-testid="nav-rank">
                    <span className="truncate">{rankName}</span>
                    {held.renown > 0 && <span className="shrink-0">&nbsp;★{held.renown}</span>}
                  </span>
                )}
              </span>
            )}
          </Link>
          <SettingsLink className={clsx('border-0 hover:bg-accent/10', collapsed ? 'h-7 w-7' : 'mr-1.5 h-8 w-8')} />
        </div>
      </div>
    </div>
  );
}
