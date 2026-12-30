import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { getGameStatRows } from '../services/db/statRows';
import { categoryForTimeControl } from '../services/chessApiService';
import { goalLineFrom, type GoalLine } from '../lib/goalLine';
import { ratingPool } from '../lib/ratingPool';

/**
 * Today's goal line: current rating → target in the onboarding time control,
 * plus this week's change (src/lib/goalLine.ts). Reads the game stat rows
 * (never the full games list), so it renders from the saved copy on a return
 * visit.
 */
export function useGoalLine(): { line: GoalLine | null; isPending: boolean } {
  const { user, profile } = useAuth();
  const rows = useQuery({
    queryKey: ['games', 'goalLineRows', user?.id],
    queryFn: async () =>
      (await getGameStatRows(user!.id)).map((g) => ({
        platform: g.platform,
        category: categoryForTimeControl(g.time_control),
        pool: ratingPool(g.platform, g.time_control),
        rated: g.rated,
        user_rating: g.user_rating,
        played_at: g.played_at ?? null,
      })),
    enabled: !!user && !user.isGuest,
    staleTime: 2 * 60_000,
  });
  const target = profile?.onboardingAnswers?.target ?? null;
  const line = rows.data
    ? goalLineFrom(rows.data, {
        target: target ? { tc: target.tc, rating: target.rating } : null,
        preferred: profile?.preferredTimeControls ?? [],
      })
    : null;
  return { line, isPending: rows.isPending };
}
