import { useState, type ReactNode } from 'react';
import { RANKS, rankId } from '../../lib/ranks';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useLeaderboard } from '../../hooks/useLeaderboard';
import type { LeaderboardMetric, LeaderboardRow, LeaderboardWindow } from '../../services/db/leaderboard';
import { Skeleton } from '../Skeleton';
import { CoinIcon } from '../icons/CoinIcon';
import { PixelFlameIcon } from '../icons/PixelFlameIcon';
import { TrainIcon } from '../icons/TrainIcon';
import { TrophyIcon } from '../icons/TrophyIcon';
import { OpeningIcon } from '../icons/OpeningIcon';
import { EndgameIcon } from '../icons/EndgameIcon';
import { TrendUpIcon } from '../icons/TrendUpIcon';
import { useSupporter } from '../../hooks/useSupporter';
import { ChessTitle } from '../ChessTitle';
import { FlairBadge } from '../FlairBadge';
import { FlairPickerModal } from '../FlairPicker';
import { KnightBust, MyKnightBust } from '../knight/KnightBust';
import { defaultAvatar } from '../../lib/avatar';

/** Tabs in order (mockup Leaderboard): Richest first, Streak last. */
const METRICS: readonly LeaderboardMetric[] = ['gold', 'solved', 'mastered', 'openings', 'endgames', 'elo', 'streak'];
const WINDOWS: readonly LeaderboardWindow[] = ['week', 'all'];

function MetricIcon({ metric, className }: { metric: LeaderboardMetric; className?: string }) {
  switch (metric) {
    case 'gold':
      return <CoinIcon className={className} />;
    case 'streak':
      return <PixelFlameIcon className={className} />;
    case 'solved':
      return <TrainIcon className={className} />;
    case 'mastered':
      return <TrophyIcon className={className} />;
    case 'openings':
      return <OpeningIcon className={className} />;
    case 'endgames':
      return <EndgameIcon className={className} />;
    case 'elo':
      return <TrendUpIcon className={className} />;
  }
}

/** Pixel shield behind the place number for the top three (gold, silver, bronze). */
const SHIELD = [
  'OOOOOOOOOOOO',
  'OffffffffffO',
  'OffffffffffO',
  'OffffffffffO',
  'OffffffffffO',
  'OffffffffffO',
  'OffffffffffO',
  '.OffffffffO.',
  '.OffffffffO.',
  '..OffffffO..',
  '...OffffO...',
  '....OOOO....',
];
const PLACE_FILL = ['#E4C36A', '#C9CED6', '#C98B5A'];

function Place({ n }: { n: number }) {
  if (n > 3) {
    return <span className="w-9 shrink-0 text-center font-mono text-base font-bold tabular-nums text-text-primary">{n}</span>;
  }
  return (
    <span className="relative flex h-9 w-9 shrink-0 items-start justify-center" data-testid="leaderboard-place-shield">
      <svg viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true" className="absolute inset-0 h-full w-full">
        {SHIELD.flatMap((row, y) =>
          [...row].map((ch, x) => (ch === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={ch === 'O' ? '#1A1A1A' : PLACE_FILL[n - 1]} />)),
        )}
      </svg>
      <span className="relative mt-[5px] font-mono text-[15px] font-bold leading-none text-[#1A1A1A]">{n}</span>
    </span>
  );
}

export function LeaderboardPanel({ heading }: { heading?: ReactNode }) {
  const { profile } = useAuth();
  const { isSupporter } = useSupporter();
  const t = useT();
  const [metric, setMetric] = useState<LeaderboardMetric>('gold');
  // This week first (audit 3.15): a newcomer can place there; all time is one tap away.
  const [window, setWindow] = useState<LeaderboardWindow>('week');
  const query = useLeaderboard(metric, window);
  const board = query.data;
  const meInTop = board?.rows.some((r) => r.isMe) ?? false;
  const optedOut = profile?.leaderboardOptOut ?? false;
  const [flairOpen, setFlairOpen] = useState(false);
  // Your own row shows your live pick (the board's copy is cached until it
  // refetches) and opens the flair picker.
  const own = { flair: profile?.flair ?? null, onEdit: () => setFlairOpen(true) };
  const caption = metric === 'gold' ? t(window === 'week' ? 'leaderboard.gold.captionWeek' : 'leaderboard.gold.captionAll') : t(`leaderboard.caption.${metric}.${window}` as MessageKey);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading ?? <span />}
        <div role="tablist" aria-label={t('leaderboard.windowTabs')} className="flex shrink-0">
          {WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              role="tab"
              aria-selected={window === w}
              onClick={() => setWindow(w)}
              className={clsx(
                'h-10 whitespace-nowrap border-2 border-text-primary px-3 font-mono text-xs font-bold uppercase transition-colors [&+&]:-ml-0.5',
                window === w ? 'bg-text-primary text-bg' : 'bg-surface text-text-primary hover:bg-accent/15',
              )}
            >
              {t(`leaderboard.window.${w}` as MessageKey)}
            </button>
          ))}
        </div>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div role="tablist" aria-label={t('leaderboard.metricTabs')} className="flex w-max gap-1.5 pb-0.5">
          {METRICS.map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={metric === m}
              onClick={() => setMetric(m)}
              data-testid={`leaderboard-tab-${m}`}
              className={clsx(
                'inline-flex h-10 items-center gap-1.5 whitespace-nowrap border-2 border-text-primary px-3 font-mono text-xs font-bold uppercase transition-colors',
                metric === m ? 'bg-text-primary text-bg' : 'bg-surface text-text-primary hover:bg-accent/15',
              )}
            >
              {m === 'gold' && <CoinIcon className="h-3.5 w-3.5 shrink-0" />}
              {m === 'streak' && <PixelFlameIcon className="h-3.5 w-3 shrink-0" />}
              {t(`leaderboard.metric.${m}` as MessageKey)}
            </button>
          ))}
        </div>
      </div>

      <p className="truncate whitespace-nowrap text-xs text-text-primary sm:text-sm" data-testid={metric === 'gold' ? 'leaderboard-gold-caption' : 'leaderboard-caption'}>
        {caption}
      </p>

      <section className="flex flex-col gap-2" data-testid="leaderboard">
        {query.isPending ? (
          Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
        ) : query.isError ? (
          <div className="card flex flex-wrap items-center gap-3" data-testid="leaderboard-error">
            <p className="text-sm text-incorrect">{t('leaderboard.error')}</p>
            <button type="button" className="btn-outline" onClick={() => void query.refetch()} disabled={query.isFetching}>
              {query.isFetching ? t('common.loading') : t('leaderboard.retry')}
            </button>
          </div>
        ) : !board || board.rows.length === 0 ? (
          <p className="card text-sm text-text-primary">{t(window === 'week' ? 'leaderboard.emptyWeek' : 'leaderboard.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {board.rows.map((r) => (
              <Row key={`${r.rank}-${r.label}`} row={r} metric={metric} own={own} />
            ))}
            {board.me && !meInTop && (
              <>
                <li aria-hidden className="py-1 text-center font-mono text-sm font-bold text-text-primary">
                  · · ·
                </li>
                <Row row={board.me} metric={metric} own={own} />
              </>
            )}
          </ol>
        )}
      </section>

      {board?.rows.some((r) => r.supporter === 'supporter') && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-text-primary" data-testid="leaderboard-baron-legend">
          <span className="inline-flex items-center gap-1 border-2 border-gold-dark bg-gold-light/25 px-1.5 py-0.5 font-mono font-bold uppercase">
            <CoinIcon className="h-3.5 w-3.5" /> {t('baron.tag')}
          </span>
          {t('leaderboard.baronLegend')}
          {!isSupporter && (
            <Link to="/supporter" className="underline hover:no-underline">
              {t('leaderboard.whatsABaron')}
            </Link>
          )}
        </p>
      )}

      <p className="text-xs text-text-primary">
        {optedOut ? (
          <>
            {t('leaderboard.hidden')}{' '}
            <Link to="/profile" className="underline hover:no-underline">
              {t('leaderboard.showMe')}
            </Link>
          </>
        ) : (
          <>
            {t('leaderboard.shownAs')}{' '}
            <Link to="/profile" className="underline hover:no-underline">
              {t('leaderboard.optOut')}
            </Link>
          </>
        )}
      </p>
      {flairOpen && <FlairPickerModal onClose={() => setFlairOpen(false)} />}
    </div>
  );
}

function formatValue(t: ReturnType<typeof useT>, metric: LeaderboardMetric, value: number): string {
  if (metric === 'elo') return `+${value.toLocaleString()}`;
  if (metric === 'streak') return t('leaderboard.days', { count: value });
  return value.toLocaleString();
}

function Row({
  row,
  metric,
  own,
}: {
  row: LeaderboardRow;
  metric: LeaderboardMetric;
  own: { flair: string | null; onEdit: () => void };
}) {
  const flair = row.isMe ? own.flair : row.flair;
  const t = useT();
  // An active Baron (perks running) gets the gold frame and the gold row.
  const baron = row.supporter === 'supporter';
  const knight = row.knightRank ? RANKS[row.knightRank - 1] : null;
  const content = (
    <>
      <Place n={row.rank} />
      {row.isMe ? (
        <MyKnightBust className="h-12 w-12" />
      ) : (
        <KnightBust parts={row.avatar ?? defaultAvatar(row.label)} loadout={row.loadout} baron={baron} className="h-12 w-12" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <ChessTitle title={row.title} />
          <span className="truncate text-base font-bold text-text-primary">{row.label}</span>
          {row.supporter && (
            <span data-testid="supporter-mark" className="inline-flex shrink-0">
              <CoinIcon className="h-3.5 w-3.5" title={row.supporter === 'supporter' ? t('baron.tag') : t('leaderboard.foundingBaron')} />
            </span>
          )}
          {row.isMe && <span className="shrink-0 bg-text-primary px-1.5 py-px font-mono text-[11px] font-bold uppercase text-bg">{t('leaderboard.you')}</span>}
          <FlairBadge flair={flair} className="hidden shrink-0 sm:inline-flex" />
        </span>
        {knight && (
          <span className="flex min-w-0 whitespace-nowrap font-mono text-xs uppercase text-text-primary" data-testid="leaderboard-knight-rank">
            {/* The Renown star sits outside the truncation, so a long rank never hides it. */}
            <span className="truncate">{t.label('rank', rankId(knight), knight.name)}</span>
            {row.renown > 0 && <span className="shrink-0">&nbsp;★{row.renown}</span>}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 font-mono text-[15px] font-bold tabular-nums text-text-primary sm:text-[17px]" data-testid="leaderboard-value">
        <MetricIcon metric={metric} className={clsx('shrink-0', metric === 'streak' ? 'h-4 w-3.5' : 'h-[18px] w-[18px]')} />
        {formatValue(t, metric, row.value)}
      </span>
    </>
  );
  const box = clsx(
    'flex h-16 w-full items-center gap-2.5 px-2.5 text-left sm:gap-3.5 sm:px-4',
    baron ? 'border-gold-dark bg-gold-light/25' : 'border-text-primary bg-surface',
    row.isMe ? 'border-[3px] shadow-card' : 'border-2',
  );
  if (!row.isMe) {
    return (
      <li className={box} data-baron={baron || undefined}>
        {content}
      </li>
    );
  }
  return (
    <li data-testid="leaderboard-me" data-baron={baron || undefined}>
      <button type="button" onClick={own.onEdit} aria-label={t('leaderboard.changeFlair')} className={clsx(box, 'transition-colors hover:bg-accent/15')}>
        {content}
      </button>
    </li>
  );
}
