import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { countUnscannedBrillianceGames, getBrilliancies } from '../services/db/brilliancies';

/** The player's Brilliant and Great moves (Vault "Brilliant" tab). */
export function useBrilliancies() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['brilliancies', user?.id],
    queryFn: getBrilliancies,
    enabled: !!user,
    staleTime: 60_000,
  });
}

/** Analyzed games the brilliant-move backfill hasn't reached yet (it runs from the dashboard). */
export function useUnscannedBrillianceCount() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['brilliancies', 'unscanned', user?.id],
    queryFn: countUnscannedBrillianceGames,
    enabled: !!user,
    staleTime: 60_000,
  });
}
