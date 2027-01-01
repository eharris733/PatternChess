import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import { useGoldStore } from '../state/goldStore';

export const GOLD_KEY = ['gold'] as const;

/**
 * The player's gold (gold.state: the server pays anything owed on read).
 * Never persisted: the balance moves with every drill. Feeds goldStore's
 * `display`, which the chip shows.
 */
export function useGold() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: [...GOLD_KEY, user?.id],
    queryFn: () => supabaseService.getGoldState(),
    enabled: !!user,
    staleTime: 60_000,
  });
  const sync = useGoldStore((s) => s.syncBalance);
  useEffect(() => {
    if (q.data) sync(q.data.balance);
  }, [q.data, sync]);
  return q;
}
