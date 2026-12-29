import { useState } from 'react';
import { RANKS, rankId } from '../../lib/ranks';
import { useT } from '../../i18n/useT';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useLeaderboard } from '../../hooks/useLeaderboard';
import type {
  LeaderboardMetric,
  LeaderboardRow,
  LeaderboardWindow,
} from '../../services/db/leaderboard';
import { Skeleton } from '../Skeleton';
import { SupporterMark } from '../SupporterMark';
import { CoinIcon } from '../icons/CoinIcon';
import { PixelFlameIcon } from '../icons/PixelFlameIcon';
import { useSupporter } from '../../hooks/useSupporter';
import { ChessTitle } from '../ChessTitle';
import { FlairBadge } from '../FlairBadge';
import { FlairPickerModal } from '../FlairPicker';
import { MyAvatar, PixelAvatar } from '../avatar/PixelAvatar';

const METRICS: Array<{ id: LeaderboardMetric; label: string; hint: string }> = [
  { id: 'gold', label: 'Richest', hint: '' },
  { id: 'solved', label: 'Solved', hint: 'Positions recalled correctly on the first try' },
  { id: 'mastered', label: 'Mastered', hint: 'Positions taken through the whole spaced-repetition ladder' },
  { id: 'openings', label: 'Openings', hint: 'Opening drills solved' },
  { id: 'endgames', label: 'Endgames', hint: 'Endgame reviews won or held' },
  { id: 'elo', label: 'Elo gained', hint: 'Rating points gained since joining, across time controls' },
  { id: 'streak', label: 'Streak', hint: 'Consecutive days trained' },
];

const WINDOWS: Array<{ id: LeaderboardWindow; label: string }> = [
  { id: 'all', label: 'All-time' },
  { id: 'week', label: 'This week' },
];

function formatValue(metric: LeaderboardMetric, value: number): string {
  switch (metric) {
    case 'elo':
      return `+${value.toLocaleString()}`;
    case 'streak':
      return `${value.toLocaleString()} ${value === 1 ? 'day' : 'days'}`;
    default:
      return value.toLocaleString();
  }
}

function windowHint(metric: LeaderboardMetric, window: LeaderboardWindow): string {
  if (window === 'all') return metric === 'streak' ? 'Longest streak ever' : 'Since joining';
  return metric === 'streak' ? 'Current streak' : 'Since Monday';
}

export function LeaderboardPanel() {
  const { profile } = useAuth();
  const { isSupporter } = useSupporter();
  const t = useT();
  const [metric, setMetric] = useState<LeaderboardMetric>('gold');
  const [window, setWindow] = useState<LeaderboardWindow>('all');
  const query = useLeaderboard(metric, window);
  const board = query.data;
  const meInTop = board?.rows.some((r) => r.isMe) ?? false;
  const optedOut = profile?.leaderboardOptOut ?? false;
  const [flairOpen, setFlairOpen] = useState(false);
  // Your own row shows your live pick (the board's copy is cached until it
  // refetches) and opens the flair picker.
  const own = { flair: profile?.flair ?? null, onEdit: () => setFlairOpen(true) };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Leaderboard metric" className="flex flex-wrap gap-1.5">
          {METRICS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={metric === m.id}
              title={m.hint || undefined}
              onClick={() => setMetric(m.id)}
              data-testid={`leaderboard-tab-${m.id}`}
              className={clsx(
                'inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-mono uppercase tracking-tight border-2 rounded-none transition-colors',
                metric === m.id
                  ? 'bg-text-primary text-bg border-text-primary'
                  : 'bg-surface text-text-primary border-text-primary hover:bg-accent/15',
              )}
            >
              {m.id === 'gold' && <CoinIcon className="h-3.5 w-3.5 shrink-0" />}
              {m.id === 'streak' && <PixelFlameIcon className="h-3.5 w-3 shrink-0" />}
              {m.id === 'gold' ? t('leaderboard.metric.gold') : m.label}
            </button>
          ))}
        </div>
        <div role="tablist" aria-label="Leaderboard window" className="flex gap-1.5">
          {WINDOWS.map((w) => (
            <button
              key={w.id}
              type="button"
              role="tab"
              aria-selected={window === w.id}
              onClick={() => setWindow(w.id)}
              className={clsx(
                'px-3 py-1.5 text-xs border-2 rounded-none transition-colors',
                window === w.id
                  ? 'bg-accent/20 border-accent text-text-primary'
                  : 'bg-surface border-text-primary/40 text-text-secondary hover:border-text-primary',
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {metric === 'gold' && (
        <p className="whitespace-nowrap text-xs text-text-primary sm:text-sm" data-testid="leaderboard-gold-caption">
          {t(window === 'week' ? 'leaderboard.gold.captionWeek' : 'leaderboard.gold.captionAll')}
        </p>
      )}

      <section className="card flex flex-col gap-3" data-testid="leaderboard">
        <header className="flex items-baseline justify-between">
          <span className="label">{metric === 'gold' ? t('leaderboard.metric.gold') : METRICS.find((m) => m.id === metric)?.label}</span>
          {metric !== 'gold' && <span className="text-text-secondary text-xs">{windowHint(metric, window)}</span>}
        </header>

        {query.isPending ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : query.isError ? (
          <div className="flex flex-wrap items-center gap-3" data-testid="leaderboard-error">
            <p className="text-incorrect text-sm">Couldn&rsquo;t load the leaderboard.</p>
            <button
              type="button"
              className="btn-outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              {query.isFetching ? 'Loading…' : 'Try again'}
            </button>
          </div>
        ) : !board || board.rows.length === 0 ? (
          <p className="text-text-secondary text-sm">
            Nobody has a score here yet{window === 'week' ? ' this week' : ''}. Train a few positions
            and check back.
          </p>
        ) : (
          <ol className="flex flex-col divide-y divide-text-primary/15">
            {board.rows.map((r) => (
              <Row key={`${r.rank}-${r.label}`} row={r} metric={metric} own={own} />
            ))}
            {board.me && !meInTop && (
              <>
                <li aria-hidden className="py-1 text-center text-text-secondary text-xs">
                  &hellip;
                </li>
                <Row row={board.me} metric={metric} own={own} />
              </>
            )}
          </ol>
        )}

        {board?.rows.some((r) => r.supporter === 'supporter') && (
          <p className="flex items-center gap-1.5 text-xs text-text-primary" data-testid="leaderboard-baron-legend">
            <span className="baron-row inline-flex items-center gap-1 px-1.5 py-0.5">
              <CoinIcon className="h-3.5 w-3.5" /> Baron
            </span>
            Barons wear the coin and a gold row.
            {!isSupporter && (
              <Link to="/supporter" className="underline hover:no-underline">
                What&rsquo;s a Baron?
              </Link>
            )}
          </p>
        )}

        <p className="text-text-secondary text-xs">
          {optedOut ? (
            <>
              You&rsquo;re hidden from leaderboards.{' '}
              <Link to="/profile" className="underline hover:no-underline">
                Show yourself in Profile
              </Link>
              .
            </>
          ) : (
            <>
              Shown as your Lichess or Chess.com username, or your display name. Prefer to stay
              off the boards?{' '}
              <Link to="/profile" className="underline hover:no-underline">
                Opt out in Profile
              </Link>
              .
            </>
          )}
        </p>
      </section>
      {flairOpen && <FlairPickerModal onClose={() => setFlairOpen(false)} />}
    </div>
  );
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
      <span
        className={clsx(
          'w-8 shrink-0 font-mono tabular-nums text-right',
          row.rank <= 3 ? 'text-gold-dark' : 'text-text-secondary',
        )}
      >
        {row.rank}
      </span>
      <span className="min-w-0 flex-1 flex items-center gap-2 text-text-primary">
        {row.isMe ? (
          <MyAvatar className="h-7 w-7 shrink-0 border border-text-primary/40" />
        ) : row.avatar ? (
          <PixelAvatar parts={row.avatar} baron={baron} className="h-7 w-7 shrink-0 border border-text-primary/40" />
        ) : null}
        <ChessTitle title={row.title} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{row.label}</span>
          {knight && (
            <span className="truncate text-xs font-semibold text-gold-dark" data-testid="leaderboard-knight-rank">
              {t.label('rank', rankId(knight), knight.name)}
            </span>
          )}
        </span>
        <SupporterMark badge={row.supporter} className="shrink-0 inline-flex" />
        <FlairBadge flair={flair} className="shrink-0 hidden sm:inline-flex" />
        {row.isMe && (
          <span className="shrink-0 text-xs text-text-secondary">
            (you{flair ? '' : ' · choose flair'})
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 font-mono tabular-nums text-text-primary" data-testid="leaderboard-value">
        {metric === 'gold' && <CoinIcon className="h-4 w-4 shrink-0" />}
        {formatValue(metric, row.value)}
      </span>
    </>
  );
  if (!row.isMe) {
    return (
      <li className={clsx('flex items-center gap-3 py-2 text-sm', baron && 'baron-row -mx-2 px-2')} data-baron={baron || undefined}>
        {content}
      </li>
    );
  }
  return (
    <li className="-mx-2" data-testid="leaderboard-me">
      <button
        type="button"
        onClick={own.onEdit}
        aria-label="Change your flair"
        title="Change your flair"
        className={clsx(
          'flex w-full items-center gap-3 px-2 py-2 text-left text-sm transition-colors hover:bg-accent/20',
          baron ? 'baron-row' : 'bg-accent/10',
        )}
      >
        {content}
      </button>
    </li>
  );
}
