import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { getBrilliancies } from '../services/db/brilliancies';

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
