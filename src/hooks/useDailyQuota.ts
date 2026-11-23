import { useEffect, useMemo, useState } from 'react';
import { useDailyPlan } from './useDailyPlan';
import { useSupporter } from './useSupporter';
import { fixedDailyLimit, GUEST_FREE_POSITIONS, nextLocalMidnight, type QuotaKind } from '../lib/dailyLimit';
import { openDailyLimit } from '../state/supporterUnlockStore';
import { useGuestWallStore } from '../state/guestWallStore';
import { useAuth } from '../auth/useAuth';

export interface QuotaState {
  /** Done today. */
  used: number;
  /** Today's free limit. */
  limit: number;
  /** A free player used it all: this kind of training is locked until `resetsAt`. */
  locked: boolean;
  /** Today's count (or the supporter status) is still loading. */
  pending: boolean;
  /** What's left today for a free player; null = unlimited (supporters). */
  remaining: number | null;
  /** Today's count really loaded (a failed fetch reads as 0 used, so don't trust `used` without it). */
  known: boolean;
}

/**
 * Free players' daily limits (src/lib/dailyLimit.ts), from the same counts as
 * the daily plan: positions = the Train goal's first attempts, openings =
 * opening drills reviewed today, endgames = play-outs finished today.
 * Supporters (and anything still loading) are never locked; /training and
 * /endgames re-check at the start of a drill.
 */
/**
 * When today's limits reset (next local midnight in `tz`, epoch ms). The
 * caller re-renders once it passes, so a `today` computed in render rolls
 * over and the locks lift without a reload.
 */
export function useLimitReset(tz: string, today: string): number {
  // `today` is a dep on purpose: a new local day means a new midnight.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resetsAt = useMemo(() => nextLocalMidnight(tz).getTime(), [tz, today]);
  const [, rerender] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => rerender((n) => n + 1), Math.max(1000, resetsAt - Date.now() + 1000));
    return () => window.clearTimeout(id);
  }, [resetsAt]);
  return resetsAt;
}

export function useDailyQuota() {
  const plan = useDailyPlan();
  const supporter = useSupporter();
  const resetsAt = useLimitReset(plan.tz, plan.today);
  // A landing guest trains GUEST_FREE_POSITIONS, then signs up (the wall).
  const guest = !!useAuth().user?.isGuest;

  const unlimited = !guest && supporter.isSupporter;
  const ready = !supporter.isPending;
  const state = (used: number, limit: number, countPending: boolean, known: boolean): QuotaState => ({
    used,
    limit,
    locked: ready && !unlimited && !countPending && used >= limit,
    pending: !ready || (!unlimited && countPending),
    remaining: unlimited ? null : Math.max(0, limit - used),
    known,
  });

  return {
    unlimited,
    ready,
    resetsAt,
    guest,
    positions: state(
      plan.drillsToday,
      guest ? GUEST_FREE_POSITIONS : plan.goals.positionsPerDay,
      plan.drillsPending,
      plan.drillsLoaded,
    ),
    openings: state(plan.openingsToday, fixedDailyLimit('openings', plan.goals.level), plan.openingsPending, plan.openingsLoaded),
    endgames: state(plan.playoutsToday, fixedDailyLimit('endgames', plan.goals.level), plan.scenariosPending, !plan.scenariosPending),
  };
}

export type DailyQuota = ReturnType<typeof useDailyQuota>;

/** The first of `kinds` whose limit is used up today, or null. */
export function lockedKind(quota: DailyQuota, kinds: QuotaKind | QuotaKind[]): QuotaKind | null {
  return (Array.isArray(kinds) ? kinds : [kinds]).find((k) => quota[k].locked) ?? null;
}

/**
 * `guard(kind | kinds)` → true when the player may start that training; when
 * any of those limits is used up it opens the daily-limit sheet for it (the
 * sign-up wall for a guest) instead and returns false.
 */
export function useQuotaGuard() {
  const quota = useDailyQuota();
  const guard = (kinds: QuotaKind | QuotaKind[]): boolean => {
    const kind = lockedKind(quota, kinds);
    if (!kind) return true;
    if (quota.guest) {
      useGuestWallStore.getState().openWall();
      return false;
    }
    openDailyLimit({ kind, limit: quota[kind].limit, resetsAt: quota.resetsAt });
    return false;
  };
  return { quota, guard };
}
