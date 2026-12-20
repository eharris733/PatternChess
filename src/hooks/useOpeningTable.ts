import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { getGameStatRows } from '../services/db/statRows';
import { categoryForTimeControl } from '../services/chessApiService';
import { resolveOutcome } from '../models/gameRecord';
import { openingTable, type OpeningGameRow, type OpeningTable } from '../lib/openingTable';

/**
 * Per-opening records for the /openings cards (src/lib/openingTable.ts),
 * from the game stat rows (never the full games list), in the player's
 * picked time controls.
 */
export function useOpeningTable(opts: { enabled?: boolean } = {}): { table: OpeningTable | null; isPending: boolean } {
  const { user, profile } = useAuth();
  const rows = useQuery({
    // Under ['games'] so sync refreshes it with the rest.
    queryKey: ['games', 'openingTableRows', user?.id],
    queryFn: async (): Promise<OpeningGameRow[]> =>
      (await getGameStatRows(user!.id)).map((g) => {
        const color = g.user_color === 'white' || g.user_color === 'black' ? g.user_color : null;
        return {
          id: g.id,
          family: g.opening_family,
          color,
          category: categoryForTimeControl(g.time_control),
          outcome: resolveOutcome(g.platform, g.result, color),
          playedAt: g.played_at ?? null,
        };
      }),
    enabled: !!user && !user.isGuest && (opts.enabled ?? true),
    staleTime: 2 * 60_000,
  });
  const preferred = profile?.preferredTimeControls;
  // One object until the data changes: callers put it in effect and memo deps.
  const table = useMemo(() => (rows.data ? openingTable(rows.data, preferred ?? []) : null), [rows.data, preferred]);
  return { table, isPending: rows.isPending };
}
