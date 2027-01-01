import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import { useGoldStore } from '../state/goldStore';
import { GOLD_KEY } from './useGold';

/**
 * Today's multiplier (gold.multiplier: gear, the streak the server counts,
 * the combo it keeps). Under GOLD_KEY, so the re-read after every payout
 * refreshes it too. Mirrors it into goldStore, where the chip adds the live
 * combo and the next coin is sized.
 */
export function useGoldMultiplier() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: [...GOLD_KEY, 'multiplier', user?.id],
    queryFn: () => supabaseService.getGoldMultiplier(),
    enabled: !!user && !user.isGuest,
    staleTime: 60_000,
  });
  const setMultiplier = useGoldStore((s) => s.setMultiplier);
  useEffect(() => {
    const d = q.data;
    if (!d) return;
    setMultiplier({ perks: d.perks ?? null, streakDays: d.streak?.days ?? 0, streakBonus: d.streak?.bonus ?? 0, streakToday: d.streak?.today ?? true, combo: d.combo?.count ?? 0 });
  }, [q.data, setMultiplier]);
  return q;
}
