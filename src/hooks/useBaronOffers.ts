import { useQuery } from '@tanstack/react-query';
import { supabaseService } from '../services/supabaseService';
import { OFFERS_FALLBACK, type BaronOffers } from '../lib/baronOffers';

/**
 * Founder seats and Lifetime places left, live from the server (public, so
 * signed-out /supporter shows them too). The full offer until it answers, so
 * nothing ever flashes "sold out". Never persisted: scarcity must be current.
 */
export function useBaronOffers(): BaronOffers & { ready: boolean } {
  const q = useQuery({
    queryKey: ['baronOffers'],
    queryFn: () => supabaseService.getBaronOffers(),
    staleTime: 60_000,
    retry: 1,
  });
  return { ...(q.data ?? OFFERS_FALLBACK), ready: q.isFetched };
}
