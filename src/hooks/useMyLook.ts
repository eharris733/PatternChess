import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import { shownItemIds, type Slot } from '../lib/equipment';

/** Query root for the player's shown gear; persisted (src/lib/queryPersist.ts) so the sidebar bust paints dressed. */
export const LOOK_ROOT = 'armoryLook';
export const lookKey = (uid: string | undefined) => [LOOK_ROOT, uid] as const;

/**
 * The worn items the player's own knight shows (armory.look: worn minus
 * hidden slots), for the busts in the sidebar, the phone header and the
 * profile. /journey writes the same answer here after every armory change
 * (`setMyLook`), so a bust never lags the armory.
 */
export function useMyLook() {
  const { user } = useAuth();
  return useQuery({
    queryKey: lookKey(user?.id),
    queryFn: () => supabaseService.getArmoryLook(),
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
}

/** Puts a fresh armory answer (journey.state or a write) into the look cache. */
export function setMyLook(qc: QueryClient, uid: string | undefined, items: ReadonlyArray<{ id: string; equipped: boolean }>, hidden: readonly Slot[]) {
  if (!uid) return;
  qc.setQueryData(lookKey(uid), shownItemIds(items, hidden));
}
