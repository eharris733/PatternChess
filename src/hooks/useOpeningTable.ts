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
  const table = rows.data ? openingTable(rows.data, profile?.preferredTimeControls ?? []) : null;
  return { table, isPending: rows.isPending };
}
