import { GoldExplainerHost, goldChipClick } from './gold/GoldExplainer';
import { ReactNode, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ARMORY_HREF, SidebarNav } from './SidebarNav';
import { ErrorBoundary } from './ErrorBoundary';
import { PgnUploadModal } from './PgnUploadModal';
import { RewardRevealHost } from './rewards/RewardRevealHost';
import { GoldHost } from './gold/GoldHost';
import { MyKnightBust } from './knight/KnightBust';
import { GoldChip } from './gold/GoldChip';
import { GoldMultiplierChip } from './gold/GoldMultiplierChip';
import { SupporterUnlockHost } from './supporter/SupporterUnlockHost';
import { SupporterThanksNotice } from './supporter/SupporterThanksNotice';
import { BrandLockup } from './BrandLogo';
import { SceneBackdropSlot } from './story/SceneBackdropSlot';
import { MenuIcon } from './icons/MenuIcon';
import { useAuth } from '../auth/useAuth';
import { installSoundUnlock, setSoundsEnabled } from '../lib/sounds';
import { useAppOpens } from '../hooks/useNextAsk';
import clsx from 'clsx';
import { useT } from '../i18n/useT';

export function AppShell({ children }: { children: ReactNode }) {
  const t = useT();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { pathname } = useLocation();
  const { profile, user } = useAuth();
  // Counts this tab session as one app open (the dashboard asks key on it).
  useAppOpens();

  useEffect(() => {
    installSoundUnlock();
  }, []);
  useEffect(() => {
    setSoundsEnabled(profile?.soundsEnabled ?? true);
  }, [profile?.soundsEnabled]);

  // Close the drawer whenever navigation happens (covers every NavLink tap).
  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  return (
    <div className="flex h-dvh overflow-hidden bg-bg text-text-primary">
      <aside
        className={clsx(
          'relative shrink-0 border-r-2 border-text-primary bg-surface hidden lg:flex flex-col transition-[width] duration-200',
          collapsed ? 'w-14' : 'w-[220px]',
          'cursor-pointer',
        )}
        // Empty space folds and unfolds it; links and buttons keep their own job.
        onClick={(e) => {
          if (!(e.target as Element).closest('a, button, input, select, [role="button"]')) setCollapsed((c) => !c);
        }}
        onTransitionEnd={(e) => {
          // Boards size off the remaining width; make sure chessground
          // recomputes its bounds once the sidebar has settled.
          if (e.target === e.currentTarget && e.propertyName === 'width') {
            document.dispatchEvent(new Event('chessground.resize'));
          }
        }}
      >
        <SidebarNav collapsed={collapsed} />
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
          className="absolute top-1/2 right-0 -translate-y-1/2 translate-x-1/2 z-10 w-6 h-6 rounded-full bg-surface border-2 border-text-primary flex items-center justify-center text-text-primary hover:bg-accent hover:text-surface hover:border-text-primary transition-colors"
        >
          <span className="text-xs leading-none">{collapsed ? '▶' : '◀'}</span>
        </button>
      </aside>
      <div className="relative isolate flex-1 min-w-0 flex flex-col">
        <SceneBackdropSlot className="absolute inset-0" />
        <header className="lg:hidden shrink-0 h-14 border-b-2 border-text-primary bg-surface flex items-center justify-between pl-3 pr-1">
          {/* A smaller wordmark on narrow phones, so the chips never touch it (audit 4.14). */}
          <Link to="/dashboard" aria-label={t('nav.dashboard')} className="mr-2 shrink-0">
            <BrandLockup size="sm" className="min-[400px]:hidden" />
            <BrandLockup size="md" className="hidden min-[400px]:inline-flex" />
          </Link>
          {!user?.isGuest && <GoldMultiplierChip className="ml-auto mr-1" compact />}
          <Link to={ARMORY_HREF} onClick={goldChipClick(user?.isGuest ? null : user?.id)} className={clsx(user?.isGuest && 'ml-auto', 'mr-1')} data-testid="header-gold">
            <GoldChip className="px-2" compact />
          </Link>
          {!user?.isGuest && (
            <Link to={ARMORY_HREF} aria-label={t('nav.yourKnight')} className="mr-0.5 shrink-0" data-testid="header-bust">
              <MyKnightBust className="h-8 w-8" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label={t('nav.openMenu')}
            className="h-11 w-11 flex items-center justify-center text-text-primary hover:bg-accent/10 transition-colors"
          >
            <MenuIcon className="h-6 w-6" />
          </button>
        </header>
        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]">
          {/* /training on a phone: tight padding so the board gets the width. */}
          <div
            className={clsx(
              // The drill screens fit the window, so they get less padding.
              'sm:p-6 lg:p-10 lg:has-[.drill-grid]:p-6 lg:has-[.jr-fit]:p-6 max-w-[1400px] mx-auto',
              pathname.startsWith('/training') ? 'px-2 pt-2 pb-4' : 'p-4',
            )}
          >
            <ErrorBoundary>{children}</ErrorBoundary>
          </div>
        </main>
      </div>
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <button
            type="button"
            aria-label={t('nav.closeMenu')}
            onClick={() => setMobileNavOpen(false)}
            className="absolute inset-0 bg-text-primary/40 backdrop-blur-sm"
          />
          <div className="relative h-full w-[260px] max-w-[80vw] bg-surface border-r-2 border-text-primary flex flex-col overflow-y-auto overscroll-contain">
            <SidebarNav collapsed={false} onLogoClick={() => setMobileNavOpen(false)} />
          </div>
        </div>
      )}
      <PgnUploadModal />
      {/* Path-rung and achievement rewards, shown once each (src/lib/rewards.ts). */}
      <RewardRevealHost />
      {/* Every supporter lock opens this sheet (openSupporterUnlock). */}
      <SupporterUnlockHost />
      <SupporterThanksNotice />
      {/* Coins flying to the chip, the session's gold, rank-ups (src/lib/gold.ts, src/lib/ranks.ts). */}
      <GoldHost />
      <GoldExplainerHost armoryHref={ARMORY_HREF} />
    </div>
  );
}
