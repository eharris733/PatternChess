import { useEffect, useMemo, useState } from 'react';
import { useDailyPlan } from './useDailyPlan';
import { useSupporter } from './useSupporter';
import { openingsPerDay } from '../lib/dailyGoal';
import {
  DAY0_GENEROUS_LIMIT,
  FREE_DAILY_LIMIT,
  GUEST_FREE_POSITIONS,
  isAccountDay0,
  nextLocalMidnight,
  type QuotaKind,
} from '../lib/dailyLimit';
import { DAY0_LIMIT, variantFor, experimentOverride } from '../lib/experiments';
import { localDate } from '../services/streakService';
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
 * Free players' daily limits (src/lib/dailyLimit.ts), counted like the daily
 * plan: positions = first attempts on blunders and endgames, openings =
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
  const user = useAuth().user;
  const guest = !!user?.isGuest;

  const unlimited = !guest && supporter.isSupporter;
  // The day-0 test (audit 3.1): only a free account on its first local day is asked for its arm.
  const day0 = !!user && !guest && !unlimited && isAccountDay0(user.createdAt, plan.tz, plan.today, localDate);
  // A tester's ?limits= override (walkthrough F14) applies on any day.
  const forced = !!user && !guest && !unlimited ? experimentOverride(DAY0_LIMIT) : null;
  const arm = forced ?? (day0 ? variantFor(DAY0_LIMIT, user!.id) : 'standard');
  const limits = arm === 'generous' ? DAY0_GENEROUS_LIMIT : FREE_DAILY_LIMIT;
  const ready = !supporter.isPending;
  const state = (used: number, limit: number, countPending: boolean, known: boolean): QuotaState => ({
    used,
    limit,
    locked: ready && !unlimited && !countPending && used >= limit,
    pending: !ready || (!unlimited && countPending),
    remaining: unlimited ? null : Math.max(0, limit - used),
    known,
  });

  const positions = state(
    plan.drillsToday,
    guest ? GUEST_FREE_POSITIONS : limits.positions,
    plan.drillsPending,
    plan.drillsLoaded,
  );
  const openings = state(plan.openingsReviewedToday, limits.openings, plan.openingsPending, plan.openingsLoaded);
  const left = (goal: number, used: number, q: QuotaState) => Math.min(Math.max(0, goal - used), q.remaining ?? Infinity);

  return {
    unlimited,
    ready,
    resetsAt,
    guest,
    /** Today's free limits (the day-0 test's generous arm raises them on an account's first day). */
    limits,
    positions,
    openings,
    endgames: state(plan.playoutsToday, limits.endgames, plan.scenariosPending, !plan.scenariosPending),
    /** What today's plan still asks for (never more than the limit leaves). */
    planLeft: {
      positions: guest ? (positions.remaining ?? 0) : left(plan.goals.positionsPerDay, plan.drillsToday, positions),
      openings: left(openingsPerDay(plan.goals), plan.openingsReviewedToday, openings),
    },
  };
}

export type DailyQuota = ReturnType<typeof useDailyQuota>;

/**
 * `guard(kind)` → true when the player may start that kind of training; when
 * it's locked it opens the daily-limit sheet instead and returns false.
 */
export function useQuotaGuard() {
  const quota = useDailyQuota();
  const guard = (kind: QuotaKind): boolean => {
    const q = quota[kind];
    if (!q.locked) return true;
    if (quota.guest) {
      useGuestWallStore.getState().openWall();
      return false;
    }
    openDailyLimit({ kind, limit: q.limit, resetsAt: quota.resetsAt });
    return false;
  };
  return { quota, guard };
}
