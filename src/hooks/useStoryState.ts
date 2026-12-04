import { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { useBotProgress } from './useBotProgress';
import { storyRewardsEarned, type DealState } from '../bots/pathways';
import { effectiveRating, SELF_RATING_MAX, SELF_RATING_MIN } from '../bots/playerStrength';
import { setStorySelfRating } from '../services/db/bots';

const EMPTY: ReadonlySet<string> = new Set();
const GUEST_KEY = 'pc:story-self-rating';

function readGuestRating(): number | null {
  try {
    const v = Number(localStorage.getItem(GUEST_KEY));
    return Number.isFinite(v) && v >= SELF_RATING_MIN && v <= SELF_RATING_MAX ? v : null;
  } catch {
    return null;
  }
}

/**
 * The Lord of the Board for this player, from `bots.progress`: who's beaten,
 * whose rewards are earned (`storyRewardsEarned`: duels, plus Apollyon via
 * the deal), the deal, and the rating the challengers adapt to (rated games,
 * else the player's own pick; a guest's pick lives in localStorage). `ready`
 * is false until loaded.
 */
export function useStoryState() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const progress = useBotProgress();
  const data = progress.data;
  const [guestRating, setGuestRating] = useState<number | null>(() => (user ? null : readGuestRating()));
  const beatenKey = (data?.beaten ?? []).slice().sort().join(',');
  const deal: DealState = useMemo(
    () => ({ dealAcceptedAt: data?.story?.dealAcceptedAt ?? null, solved: data?.story?.solved ?? 0 }),
    [data?.story?.dealAcceptedAt, data?.story?.solved],
  );
  const beaten = useMemo<ReadonlySet<string>>(() => (beatenKey ? new Set(beatenKey.split(',')) : EMPTY), [beatenKey]);
  const earned = useMemo(() => storyRewardsEarned(beaten, deal), [beaten, deal]);
  const fromGames = data?.story?.rating ?? null;
  const selfRating = user ? (data?.story?.selfRating ?? null) : guestRating;

  const setSelfRating = useCallback(
    async (rating: number) => {
      const r = Math.round(Math.max(SELF_RATING_MIN, Math.min(SELF_RATING_MAX, rating)) / 10) * 10;
      if (!user) {
        try {
          localStorage.setItem(GUEST_KEY, String(r));
        } catch {
          /* private mode: this visit only */
        }
        setGuestRating(r);
        return;
      }
      await setStorySelfRating(r);
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
    },
    [user, queryClient],
  );

  return {
    ready: !user || !progress.isPending,
    beaten,
    earned,
    deal,
    ratingFromGames: fromGames,
    selfRating,
    /** What the challengers play relative to (null: ask the player). */
    rating: effectiveRating(fromGames?.rating ?? null, selfRating),
    record: data?.progress ?? [],
    setSelfRating,
  };
}
