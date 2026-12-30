import { useQuery } from '@tanstack/react-query';
import { supabaseService, type LandingStats } from '../services/supabaseService';
import snapshot from '../generated/landingStats.json';

/**
 * Build-time snapshot of the same RPC (scripts/fetch-landing-stats.mjs). Used
 * as placeholder data so the social-proof card renders on first paint — and
 * in the prerendered HTML — instead of popping in when the network returns.
 */
export const LANDING_STATS_SNAPSHOT: LandingStats = snapshot;

const validTotal = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/**
 * What the page shows: the live numbers, but never below the build-time
 * snapshot. Both are running totals ("Positions solved", "Elo gained"), so a
 * live value under the snapshot (rows deleted since the build, a failed or
 * partial RPC) would read as the number going down; keep the snapshot's value
 * then. An invalid or missing live payload shows the snapshot unchanged.
 *
 * Elo gained compares like with like: the number computed under the newer
 * rule (`eloRule`, src/lib/ratingPool.ts) wins outright, so a snapshot or a
 * still-cached server value from the old rule never holds the old, inflated
 * total up.
 */
export function displayLandingStats(
  live: LandingStats | null | undefined,
  base: LandingStats = LANDING_STATS_SNAPSHOT,
): LandingStats {
  if (!live) return base;
  const pick = (l: unknown, b: number) => (validTotal(l) && l > b ? l : b);
  const liveRule = live.eloRule ?? 1;
  const baseRule = base.eloRule ?? 1;
  const eloGained =
    liveRule === baseRule
      ? pick(live.eloGained, base.eloGained)
      : liveRule > baseRule && validTotal(live.eloGained)
        ? live.eloGained
        : base.eloGained;
  return {
    positionsReviewed: pick(live.positionsReviewed, base.positionsReviewed),
    eloGained,
    eloRule: liveRule > baseRule && validTotal(live.eloGained) ? liveRule : baseRule,
    computedAt: live.computedAt || base.computedAt,
  };
}

/**
 * Global social-proof stats for the landing page. No auth gate — landing
 * visitors are anonymous. Long client cache on top of the RPC's own 6h
 * server-side cache, so a session calls the RPC at most once. `data` is
 * already merged with the snapshot (`displayLandingStats`); on an RPC error it
 * stays undefined, so callers fall back to `LANDING_STATS_SNAPSHOT` silently.
 */
export function useLandingStats() {
  return useQuery({
    queryKey: ['landing', 'stats'],
    queryFn: () => supabaseService.getLandingStats(),
    placeholderData: LANDING_STATS_SNAPSHOT,
    select: (d) => displayLandingStats(d),
    staleTime: 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
}
