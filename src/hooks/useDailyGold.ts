import { useEffect } from 'react';
import { useAuth } from '../auth/useAuth';
import { detectTimezone, localDate } from '../services/streakService';
import { supabaseService } from '../services/supabaseService';
import { awardGold } from '../state/goldStore';

const KEY = (uid: string, day: string) => `pc:gold-daily:${uid}:${day}`;
const inFlight = new Set<string>();

/**
 * Claims the finished-plan bonus (gold.claimDaily) once `allDone` turns true,
 * then shows the coin. A paid claim is remembered per local date in this
 * browser; a 0 (already paid elsewhere, or the server doesn't count the plan
 * as done yet) is asked again on the next mount. The server pays once per date. Mounted where useDailyPlan already runs (the plan card, the
 * complete screen), never on every page.
 */
export function useDailyGoldClaim(allDone: boolean): void {
  const { user, profile } = useAuth();
  const uid = user?.id;
  const tz = profile?.timezone ?? detectTimezone();
  useEffect(() => {
    if (!uid || !allDone) return;
    const day = localDate(tz);
    const key = KEY(uid, day);
    try {
      if (localStorage.getItem(key) || inFlight.has(key)) return;
    } catch {
      return;
    }
    inFlight.add(key);
    supabaseService
      .claimDailyGold(day)
      .then((gold) => {
        if (gold <= 0) return;
        try {
          localStorage.setItem(key, '1');
        } catch {
          /* private mode */
        }
        awardGold('daily_plan', gold);
      })
      .catch(() => {
        /* the next visit retries */
      })
      .finally(() => inFlight.delete(key));
  }, [uid, allDone, tz]);
}
