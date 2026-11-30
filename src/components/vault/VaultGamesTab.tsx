import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, Link } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useGames } from '../../hooks/useGames';
import { useSyncStore } from '../../state/syncStore';
import { usePgnUploadStore } from '../../state/pgnUploadStore';
import { supabaseService } from '../../services/supabaseService';
import { platformGameUrl } from '../../services/externalAnalysisUrlService';
import { loadAnalyzedSet, persistAnalyzedSet } from '../../services/analyzedGamesStore';
import { orderedPlayers } from '../../models/gameRecord';
import type { GameRecord } from '../../models/gameRecord';
import type { Blunder } from '../../models/blunder';
import { TrashIcon } from '../icons/TrashIcon';
import { ChevronIcon } from '../icons/ChevronIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { VaultSelect } from './VaultSelect';
import { ResultBadge } from './ResultBadge';
import { GameBlunderThumbs } from './GameBlunderThumbs';
import { PositionPreviewModal } from './PositionPreviewModal';
import { BulkDeleteGamesModal } from './BulkDeleteGamesModal';
import {
  BLUNDER_FILTERS,
  gameOutcome,
  gameSortTime,
  matchesBlunderFilter,
  formatDate,
  type BlunderFilter,
  type ResultFilter,
  type SortOrder,
} from './vaultHelpers';
import { useT } from '../../i18n/useT';

/** Rows rendered per "Show more" step — thousands of rows at once made the tab sluggish. */
const PAGE = 50;

/** The synced-games list: filters, per-game blunders, delete. */
export function VaultGamesTab() {
  const navigate = useNavigate();
  const t = useT();
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const { data: games, isLoading } = useGames();
  const [deleteTarget, setDeleteTarget] = useState<GameRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const [blunderFilter, setBlunderFilter] = useState<BlunderFilter>('all');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');
  const [search, setSearch] = useState('');
  // Filtering thousands of games runs off the deferred value, so typing stays responsive.
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<SortOrder>('newest');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ blunder: Blunder; game: GameRecord } | null>(
    null,
  );

  const confirmDeleteGame = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const deleted = await supabaseService.deleteGame(deleteTarget.id);
      if (deleted === 0) {
        // No error raised, but nothing was removed — typically a row-level
        // policy block. Surface it instead of pretending the delete worked.
        setDeleteError(
          t('vault.games.deleteError'),
        );
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['games', user?.id] });
      await queryClient.invalidateQueries({ queryKey: ['blunderCounts', user?.id] });
      await queryClient.invalidateQueries({ queryKey: ['blunders'] });
      setDeleteTarget(null);
    } catch (err) {
      console.error('Failed to delete game', err);
      setDeleteError(err instanceof Error ? err.message : t('train.deleteFailed'));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, queryClient, user?.id]);
  const { data: blunderCounts } = useQuery({
    queryKey: ['blunderCounts', user?.id],
    queryFn: () => supabaseService.getBlunderCountsByGame({ userId: user?.id }),
    enabled: !!user,
  });
  const [analyzedIds, setAnalyzedIds] = useState<Set<string>>(() => loadAnalyzedSet(user?.id));
  const markAnalyzed = useCallback(
    (gameId: string) => {
      if (!user?.id) return;
      setAnalyzedIds((prev) => {
        if (prev.has(gameId)) return prev;
        const next = new Set(prev);
        next.add(gameId);
        persistAnalyzedSet(user.id, next);
        return next;
      });
    },
    [user?.id],
  );
  const triggerNow = useSyncStore((s) => s.triggerNow);
  const isSyncing = useSyncStore((s) => {
    const busy = (phase: string) =>
      phase === 'fetching' || phase === 'inserting' || phase === 'analyzing';
    return busy(s.providers.lichess.phase) || busy(s.providers.chesscom.phase);
  });
  const openUpload = usePgnUploadStore((s) => s.openModal);
  const hasAccount = !!(profile?.lichessUsername || profile?.chesscomUsername);

  const filterCounts = useMemo(() => {
    const counts = {} as Record<BlunderFilter, number>;
    for (const f of BLUNDER_FILTERS) counts[f.key] = 0;
    for (const g of games ?? []) {
      const count = blunderCounts?.[g.id] ?? 0;
      for (const f of BLUNDER_FILTERS) {
        if (matchesBlunderFilter(f.key, g, count)) counts[f.key]++;
      }
    }
    return counts;
  }, [games, blunderCounts]);

  const filteredGames = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const items = (games ?? []).filter((g) => {
      const count = blunderCounts?.[g.id] ?? 0;
      if (!matchesBlunderFilter(blunderFilter, g, count)) return false;
      if (resultFilter !== 'all' && gameOutcome(g) !== resultFilter) return false;
      if (q) {
        const hay = [g.opponent, g.username, g.openingName ?? '', g.platform]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const byDateDesc = (a: GameRecord, b: GameRecord) => gameSortTime(b) - gameSortTime(a);
    if (sort === 'oldest') items.sort((a, b) => gameSortTime(a) - gameSortTime(b));
    else if (sort === 'blunders')
      items.sort(
        (a, b) =>
          (blunderCounts?.[b.id] ?? 0) - (blunderCounts?.[a.id] ?? 0) || byDateDesc(a, b),
      );
    else items.sort(byDateDesc);
    return items;
  }, [games, blunderCounts, blunderFilter, resultFilter, deferredSearch, sort]);

  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    setShown(PAGE);
  }, [blunderFilter, resultFilter, deferredSearch, sort]);

  const toggleExpanded = useCallback(
    (gameId: string) => setExpandedId((cur) => (cur === gameId ? null : gameId)),
    [],
  );
  const requestDelete = useCallback((game: GameRecord) => {
    setDeleteError(null);
    setDeleteTarget(game);
  }, []);
  const openPreview = useCallback(
    (blunder: Blunder, game: GameRecord) => setPreview({ blunder, game }),
    [],
  );

  const filtersActive =
    blunderFilter !== 'all' || resultFilter !== 'all' || search.trim() !== '';

  const clearFilters = useCallback(() => {
    setBlunderFilter('all');
    setResultFilter('all');
    setSearch('');
  }, []);

  if (isLoading) {
    return <div className="text-text-primary text-sm">{t('common.loading')}</div>;
  }

  if (!games || games.length === 0) {
    return (
      <div className="card text-center flex flex-col gap-4">
        <h2 className="heading-lg">{t('vault.games.none')}</h2>
        <p className="text-text-primary text-sm">
          {hasAccount
            ? t('vault.games.noneSync')
            : t('vault.games.noneConnect')}
        </p>
        <div className="flex items-center justify-center gap-3 flex-wrap">
          {hasAccount ? (
            <button
              className="btn-primary"
              disabled={isSyncing || !profile}
              onClick={() => profile && void triggerNow(profile)}
            >
              {isSyncing ? t('sync.syncing') : t('vault.games.syncNow')}
            </button>
          ) : (
            <button className="btn-primary" onClick={() => navigate('/profile')}>
              {t('vault.games.goProfile')}
            </button>
          )}
          <button className="btn-outline" onClick={openUpload}>
            {t('vault.upload')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-text-primary text-sm">
          {t('vault.games.synced', { count: games.length })}
        </p>
        <button
          type="button"
          className="btn-ghost text-xs h-10 px-3 lg:h-7 lg:px-2 inline-flex items-center gap-1"
          onClick={() => setBulkDeleteOpen(true)}
        >
          <TrashIcon className="h-3.5 w-3.5" />
          {t('vault.games.deleteMany')}
        </button>
      </div>

      <div className="card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('vault.games.filterBlunders')}>
          {BLUNDER_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="pill"
              aria-pressed={blunderFilter === f.key}
              onClick={() => setBlunderFilter(f.key)}
            >
              {t(f.label)}
              <span className="ml-1.5 text-text-primary">{filterCounts[f.key]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            className="input h-9 flex-1 min-w-[10rem]"
            placeholder={t('vault.games.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t('vault.games.searchAria')}
          />
          <VaultSelect
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value as ResultFilter)}
            aria-label={t('vault.games.filterResult')}
          >
            <option value="all">{t('vault.games.anyResult')}</option>
            <option value="win">{t('vault.games.wins')}</option>
            <option value="loss">{t('vault.games.losses')}</option>
            <option value="draw">{t('vault.games.draws')}</option>
          </VaultSelect>
          <VaultSelect
            value={sort}
            onChange={(e) => setSort(e.target.value as SortOrder)}
            aria-label={t('vault.games.sort')}
          >
            <option value="newest">{t('vault.games.newest')}</option>
            <option value="oldest">{t('vault.games.oldest')}</option>
            <option value="blunders">{t('vault.games.mostBlunders')}</option>
          </VaultSelect>
        </div>
        {filtersActive && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-text-primary">
              {t('vault.games.showing', { shown: filteredGames.length, count: games.length })}
            </span>
            <button
              type="button"
              className="btn-ghost text-xs h-10 px-3 lg:h-7 lg:px-2 inline-flex items-center gap-1"
              onClick={clearFilters}
            >
              <CloseIcon className="h-3 w-3" />
              {t('vault.filter.clear')}
            </button>
          </div>
        )}
      </div>

      {filteredGames.length === 0 ? (
        <div className="card text-center flex flex-col items-center gap-3">
          <p className="text-text-primary text-sm">{t('vault.games.noMatch')}</p>
          <button className="btn-outline" onClick={clearFilters}>
            {t('vault.filter.clear')}
          </button>
        </div>
      ) : (
        <>
          <ul className="card divide-y divide-text-primary/15 p-0 overflow-hidden">
            {filteredGames.slice(0, shown).map((g) => (
              <GameRow
                key={g.id}
                game={g}
                blunderCount={blunderCounts?.[g.id] ?? 0}
                expanded={expandedId === g.id}
                analyzed={analyzedIds.has(g.id)}
                onToggle={toggleExpanded}
                onAnalyze={markAnalyzed}
                onDelete={requestDelete}
                onPreview={openPreview}
              />
            ))}
          </ul>
          {filteredGames.length > shown && (
            <button
              type="button"
              className="btn-outline self-center"
              onClick={() => setShown((n) => n + PAGE)}
            >
              {t('vault.showMoreLeft', { count: filteredGames.length - shown })}
            </button>
          )}
        </>
      )}

      {preview && (
        <PositionPreviewModal
          blunder={preview.blunder}
          game={preview.game}
          onClose={() => setPreview(null)}
        />
      )}

      {bulkDeleteOpen && (
        <BulkDeleteGamesModal
          games={games}
          onClose={() => setBulkDeleteOpen(false)}
          // Everything keyed off games (stats, openings, endgames) is stale now.
          onDeleted={() => void queryClient.invalidateQueries()}
        />
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/40 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('vault.games.deleteGame')}
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="card max-w-md w-full flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h2 className="heading-lg">{t('vault.games.deleteTitle')}</h2>
            </header>
            <p className="text-text-primary text-sm">
              {t.rich('vault.games.deleteBody', {
                game: (
                  <span className="text-text-primary font-medium">
                    {orderedPlayers(deleteTarget.username, deleteTarget.opponent, deleteTarget.userColor).reduce(
                      (a, b) => t('train.panel.vs', { a, b }),
                    )}
                  </span>
                ),
              })}
            </p>
            {deleteError && (
              <div className="bg-incorrect/10 border-2 border-incorrect/50 text-incorrect rounded-none p-3 text-sm">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                className="btn-ghost"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn-primary bg-incorrect hover:bg-incorrect border-incorrect inline-flex items-center gap-1.5"
                disabled={deleting}
                onClick={confirmDeleteGame}
              >
                <TrashIcon className="h-4 w-4" />
                {deleting ? t('deleteModal.deleting') : t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface GameRowProps {
  game: GameRecord;
  blunderCount: number;
  expanded: boolean;
  analyzed: boolean;
  onToggle: (gameId: string) => void;
  onAnalyze: (gameId: string) => void;
  onDelete: (game: GameRecord) => void;
  onPreview: (blunder: Blunder, game: GameRecord) => void;
}

/** One game in the list. Memoized so expanding a row doesn't re-render the rest. */
const GameRow = memo(function GameRow({
  game: g,
  blunderCount,
  expanded,
  analyzed,
  onToggle,
  onAnalyze,
  onDelete,
  onPreview,
}: GameRowProps) {
  const t = useT();
  const externalUrl = platformGameUrl(g);
  const outcome = gameOutcome(g);
  const [first, second] = orderedPlayers(g.username, g.opponent, g.userColor);
  const blunderLabel = !g.analyzedAt
    ? t('vault.games.notAnalyzed')
    : blunderCount === 0
      ? t('vault.games.noBlunders')
      : t('vault.games.blunders', { count: blunderCount });
  return (
    <li>
      <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-medium truncate">
            {t.rich('train.panel.vs', { a: first, b: <span className="text-text-primary">{second}</span> })}
          </span>
          <span className="text-xs text-text-primary mt-0.5">
            {g.platform} · {g.timeControl ?? '—'} ·{' '}
            {g.playedAt ? formatDate(g.playedAt, t.locale) : t('vault.games.unknownDate')}
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {blunderCount > 0 ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-mistake hover:underline"
              aria-expanded={expanded}
              onClick={() => onToggle(g.id)}
            >
              {blunderLabel}
              <ChevronIcon
                className={clsx('h-3.5 w-3.5 transition-transform', expanded && 'rotate-90')}
              />
            </button>
          ) : (
            <span className="text-xs text-text-primary">{blunderLabel}</span>
          )}
          <ResultBadge outcome={outcome} />
          <Link to={`/review/${g.id}`} className="btn-outline h-8 px-3 text-xs" data-testid="vault-game-review">
            {t('vault.games.review')}
          </Link>
          {externalUrl ? (
            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={clsx('btn-ghost text-xs gap-1', analyzed && 'text-text-primary')}
              title={t('vault.games.openAnalysis', { platform: g.platform })}
              onClick={() => onAnalyze(g.id)}
              onAuxClick={(e) => {
                if (e.button === 1) onAnalyze(g.id);
              }}
            >
              {analyzed ? t('vault.games.reanalyze') : t('vault.games.analyze')} <span aria-hidden>↗</span>
            </a>
          ) : (
            <span className="btn-ghost text-xs gap-1 opacity-40 cursor-not-allowed">
              {t('vault.games.analyze')} <span aria-hidden>↗</span>
            </span>
          )}
          <button
            type="button"
            className="btn-ghost text-xs text-text-primary hover:text-incorrect inline-flex items-center"
            onClick={() => onDelete(g)}
            aria-label={t('vault.games.deleteGame')}
          >
            <TrashIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
      {expanded && <GameBlunderThumbs game={g} onPreview={(blunder) => onPreview(blunder, g)} />}
    </li>
  );
});
