import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { getBotProgress, type BotProgress } from '../services/db/bots';

/** The bot ladder for this player (`bots.progress`). */
export function useBotProgress() {
  const { user } = useAuth();
  return useQuery<BotProgress>({
    queryKey: ['bots', 'progress', user?.id],
    queryFn: getBotProgress,
    enabled: !!user,
    staleTime: 30_000,
  });
}
