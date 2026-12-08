import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import type { LeaderboardMetric, LeaderboardWindow } from '../services/db/leaderboard';

export function useLeaderboard(metric: LeaderboardMetric, window: LeaderboardWindow) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['leaderboard', metric, window, user?.id],
    queryFn: () => supabaseService.getLeaderboard(metric, window),
    enabled: !!user,
    staleTime: 60_000,
    // The server serves a cached ranking, but a busy D1 can still fail one
    // request; a couple of spaced retries ride that out.
    retry: 2,
    retryDelay: (attempt) => 1000 * 2 ** attempt,
  });
}
