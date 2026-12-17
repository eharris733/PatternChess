import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Blunder } from '../../models/blunder';
import type { GameRecord } from '../../models/gameRecord';
import { epdOf } from '../../chess/openingDeviation';
import { useOpeningDeviations } from '../../hooks/useOpeningDeviations';
import { fetchGamesByIds } from '../../routes/training/trainingQueue';
import { categoryForTimeControl } from '../../services/chessApiService';
import { timeControlKey } from '../../lib/timeControlLabel';
import { gameOutcome } from '../vault/vaultHelpers';
import { ResultBadge } from '../vault/ResultBadge';
import { useT } from '../../i18n/useT';

/** Games listed under an answered opening drill; the rest are "+N more". */
export const POSITION_GAMES_SHOWN = 5;

/**
 * The player's games that reached a position: the drill's own game plus
 * every game whose theory exit (/openings) was from the same position.
 */
export function positionGameIds(
  fen: string,
  ownGameId: string | null,
  leaks: readonly { fenBefore: string; gameIds: string[] }[],
): string[] {
  const epd = epdOf(fen);
  const ids = new Set<string>();
  if (ownGameId) ids.add(ownGameId);
  for (const l of leaks) if (epdOf(l.fenBefore) === epd) for (const id of l.gameIds) ids.add(id);
  return [...ids];
}

function playedTime(g: GameRecord): number {
  return (g.playedAt ?? g.createdAt).getTime();
}

/**
 * "Your games" under an answered opening drill (review round 2): result from
 * the player's side, opponent, date and time control, newest first, each
 * opening that game's review.
 */
export function OpeningPositionGames({ blunder }: { blunder: Blunder }) {
  const t = useT();
  const deviations = useOpeningDeviations(true);
  const ids = useMemo(
    () => positionGameIds(blunder.fen, blunder.gameId, (deviations.data ?? []).flatMap((s) => s.leaks)),
    [blunder.fen, blunder.gameId, deviations.data],
  );
  const games = useQuery({
    queryKey: ['drillPositionGames', [...ids].sort().join(',')],
    queryFn: async () => [...(await fetchGamesByIds(ids)).values()].sort((a, b) => playedTime(b) - playedTime(a)),
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
  });
  const list = games.data ?? [];
  if (list.length === 0) return null;
  const shown = list.slice(0, POSITION_GAMES_SHOWN);
  const more = list.length - shown.length;
  const thisYear = new Date().getFullYear();

  return (
    <div className="flex flex-col gap-1.5" data-testid="opening-position-games">
      <span className="label">{t('train.opening.lineGames')}</span>
      <ul className="flex flex-col border-2 border-text-primary/15">
        {shown.map((g) => {
          const tc = categoryForTimeControl(g.timeControl);
          const when = g.playedAt
            ? g.playedAt.toLocaleDateString(t.locale, {
                month: 'short',
                day: 'numeric',
                ...(g.playedAt.getFullYear() === thisYear ? {} : { year: 'numeric' }),
              })
            : null;
          return (
            <li key={g.id} className="border-b border-text-primary/15 last:border-b-0">
              <Link
                to={`/review/${g.id}`}
                className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-accent/10"
                data-testid="opening-position-game"
              >
                <ResultBadge outcome={gameOutcome(g)} />
                <span className="min-w-0 flex-1 truncate">{t('train.opening.vsOpponent', { name: g.opponent })}</span>
                <span className="shrink-0 font-mono text-xs tabular-nums">
                  {[when, tc ? t(timeControlKey(tc)) : null].filter(Boolean).join(' · ')}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <span className="font-mono text-xs text-text-primary" data-testid="opening-position-games-more">
          {t('train.opening.moreGames', { more: String(more) })}
        </span>
      )}
    </div>
  );
}
