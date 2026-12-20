import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { endgameFacts, type EndgameFact } from '../lib/endgameRecord';
import { resolveOutcome } from '../models/gameRecord';
import { getGameStatRows } from '../services/db/statRows';
import type { EndgameType } from '../chess/endgameType';

const NONE: ReadonlyMap<EndgameType, EndgameFact> = new Map();

/** "You lose 53% of level rook endgames", per kind of endgame. */
export function useEndgameFacts(): ReadonlyMap<EndgameType, EndgameFact> {
  const { user } = useAuth();
  const rows = useQuery({
    queryKey: ['games', 'endgameRecord', user?.id],
    queryFn: async () =>
      (await getGameStatRows(user!.id)).map((g) => ({
        endgame: g.endgame ?? null,
        outcome: resolveOutcome(g.platform, g.result, g.user_color === 'white' || g.user_color === 'black' ? g.user_color : null),
      })),
    enabled: !!user && !user.isGuest,
    staleTime: 2 * 60_000,
  });
  return useMemo(() => (rows.data ? endgameFacts(rows.data) : NONE), [rows.data]);
}
