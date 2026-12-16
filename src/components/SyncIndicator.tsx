import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../auth/useAuth';
import { retryWithProfile, useSyncStore } from '../state/syncStore';
import type { ProviderProgress } from '../services/syncService';
import { fetchingHeadline, monthDetail, summarizeFetch } from '../lib/syncProgress';
import { CheckIcon } from './icons/CheckIcon';
import { CloseIcon } from './icons/CloseIcon';
import { PlatformLogo, type PlatformId } from './icons/PlatformLogos';
import { useT } from '../i18n/useT';

type Aggregate = 'none' | 'idle' | 'syncing' | 'done' | 'error';

function aggregate(
  hasLichess: boolean,
  hasChesscom: boolean,
  l: ProviderProgress,
  c: ProviderProgress,
): Aggregate {
  if (!hasLichess && !hasChesscom) return 'none';
  const states = [
    hasLichess ? l.phase : 'idle',
    hasChesscom ? c.phase : 'idle',
  ];
  if (
    states.includes('fetching') ||
    states.includes('inserting') ||
    states.includes('analyzing')
  ) {
    return 'syncing';
  }
  if (states.includes('error')) return 'error';
  if (states.includes('done')) return 'done';
  return 'idle';
}

export function SyncIndicator({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const providers = useSyncStore((s) => s.providers);
  const triggerNow = useSyncStore((s) => s.triggerNow);
  const [collapseDone, setCollapseDone] = useState(false);

  const hasLichess = !!profile?.lichessUsername;
  const hasChesscom = !!profile?.chesscomUsername;
  const agg = aggregate(hasLichess, hasChesscom, providers.lichess, providers.chesscom);
  const rateLimited =
    (hasLichess && providers.lichess.phase === 'error' && !!providers.lichess.rateLimited) ||
    (hasChesscom && providers.chesscom.phase === 'error' && !!providers.chesscom.rateLimited);

  useEffect(() => {
    setCollapseDone(false);
    if (agg === 'done') {
      const t = window.setTimeout(() => setCollapseDone(true), 4000);
      return () => window.clearTimeout(t);
    }
  }, [agg, providers.lichess.phase, providers.chesscom.phase]);

  const linked: ProviderProgress[] = [
    ...(hasLichess ? [providers.lichess] : []),
    ...(hasChesscom ? [providers.chesscom] : []),
  ];
  const totalInserted = linked.reduce((n, p) => n + p.inserted, 0);
  const totalBlundersFound = linked.reduce((n, p) => n + p.blundersFound, 0);
  const fetch = summarizeFetch(linked);
  const saving = linked.filter((p) => p.phase === 'inserting');
  const analyzing = linked.filter((p) => p.phase === 'analyzing');
  const analyzedGames = analyzing.reduce((n, p) => n + p.analyzeGameIndex, 0);
  const analyzeTotal = analyzing.reduce((n, p) => n + p.analyzeGamesTotal, 0);

  const collapseToIdle = agg === 'done' && collapseDone;
  const display: Aggregate = collapseToIdle ? 'idle' : agg;

  // The platforms this line is about: the ones still working while syncing,
  // otherwise every linked one.
  const busy = (p: ProviderProgress) => p.phase === 'fetching' || p.phase === 'inserting' || p.phase === 'analyzing';
  const linkedPlatforms: { id: PlatformId; progress: ProviderProgress }[] = [
    ...(hasLichess ? [{ id: 'lichess' as const, progress: providers.lichess }] : []),
    ...(hasChesscom ? [{ id: 'chesscom' as const, progress: providers.chesscom }] : []),
  ];
  const shownPlatforms = (
    display === 'syncing' ? linkedPlatforms.filter((p) => busy(p.progress)) : linkedPlatforms
  ).map((p) => p.id);

  const headline = (() => {
    if (display === 'none') return t('sync.connect');
    if (display === 'syncing') {
      // A provider still downloading leads: its count is the one that moves.
      if (fetch) return fetchingHeadline(fetch, t);
      if (saving.length > 0) {
        const n = saving.reduce((sum, p) => sum + (p.total ?? p.fetched), 0);
        return t('sync.saving', { count: n });
      }
      if (analyzing.length > 0 && analyzeTotal > 0) {
        return t('sync.analyzing', { at: Math.min(analyzedGames + 1, analyzeTotal), total: analyzeTotal });
      }
      return t('sync.syncing');
    }
    if (display === 'done') {
      const parts: string[] = [];
      if (totalInserted > 0) parts.push(t('sync.plusGames', { count: totalInserted }));
      if (totalBlundersFound > 0) parts.push(t('sync.plusBlunders', { count: totalBlundersFound }));
      return parts.length > 0 ? parts.join(' · ') : t('sync.upToDate');
    }
    if (display === 'error') return rateLimited ? t('sync.rateLimited') : t('sync.failed');
    return t('sync.upToDate');
  })();

  const glyph =
    display === 'syncing' ? (
      <span className="inline-block w-3.5 h-3.5 border-2 border-gold-dark border-t-transparent rounded-full animate-spin" />
    ) : display === 'done' ? (
      <CheckIcon className="w-3.5 h-3.5 text-correct" />
    ) : display === 'error' ? (
      <CloseIcon className="w-3.5 h-3.5 text-incorrect" />
    ) : display === 'none' ? (
      <span className="text-text-primary">+</span>
    ) : (
      <CheckIcon className="w-3.5 h-3.5 text-correct" />
    );

  const isBusy = display === 'syncing';

  const onClick = () => {
    if (display === 'none') {
      navigate('/profile');
      return;
    }
    if (isBusy || !profile) return;
    if (display === 'error') {
      if (hasLichess && providers.lichess.phase === 'error') {
        void retryWithProfile(profile, 'lichess');
      }
      if (hasChesscom && providers.chesscom.phase === 'error') {
        void retryWithProfile(profile, 'chess.com');
      }
      return;
    }
    void triggerNow(profile);
  };

  const subTitle = (() => {
    if (display === 'syncing') {
      if (fetch) {
        const months = fetch.monthCounts
          ? monthDetail({ monthsDone: fetch.monthCounts.done, monthsTotal: fetch.monthCounts.total }, t)
          : null;
        return months ? t('sync.gamesMonths', { months }) : t('sync.games');
      }
      if (analyzing.length > 0 && totalBlundersFound > 0) {
        return t('sync.blundersFound', { count: totalBlundersFound });
      }
      return null;
    }
    if (display === 'none') return t('sync.toStart');
    if (display === 'error') return rateLimited ? t('sync.waitRetry') : t('sync.tapRetry');
    return t('sync.tapSync');
  })();

  // The profile is still loading (right after sign-in): say nothing rather
  // than "Connect account" to someone who just gave their username.
  if (!profile) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isBusy}
      aria-label={t('sync.aria', { headline })}
      title={collapsed ? headline : undefined}
      className={clsx(
        'mx-2 mb-1 flex items-center gap-3 py-2 rounded-none font-mono uppercase text-xs tracking-tight transition-colors text-left',
        collapsed ? 'justify-center px-0' : 'px-3',
        'text-text-primary hover:bg-text-primary/5 hover:text-text-primary',
        'disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-text-primary',
      )}
    >
      <span className="shrink-0 w-4 flex items-center justify-center text-base">{glyph}</span>
      {!collapsed && (
        <span className="flex flex-col min-w-0">
          <span className="truncate text-text-primary">{headline}</span>
          {(subTitle || shownPlatforms.length > 0) && (
            <span className="flex items-center gap-1 min-w-0 text-[10px] tracking-tight text-text-primary normal-case">
              {shownPlatforms.map((id) => (
                <PlatformLogo key={id} platform={id} className="h-3 w-3 shrink-0" />
              ))}
              {subTitle && <span className="truncate">{subTitle}</span>}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
