import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { playSound } from '../lib/sounds';
import { useCourseProgress } from './useCourseProgress';
import { useBlunderStats } from './useBlunderStats';
import { useGames } from './useGames';
import { useEndgameScenarios } from './useEndgameScenarios';
import { useBookDepthGames, useTrainingTotals } from './useTrainingTotals';
import { ratingProgressFromGames } from './useRatingProgress';
import { srBucket } from '../models/blunder';
import { ACHIEVEMENTS_RECORDED_EVENT, recordAchievements } from '../services/db/achievements';
import { detectTimezone, localDate } from '../services/streakService';
import {
  AchievementMetrics,
  EMPTY_METRICS,
  evaluateAchievements,
  type EvaluatedAchievement,
} from '../lib/achievements';

// "Viewed" = earned ids the user has seen on /achievements. Separate from the
// chime's seen-set above, which is written wherever the hook first runs.
const VIEWED_EVENT = 'pc:ach-viewed';
const viewedStorageKey = (profileId: string) => `pc:ach-viewed:${profileId}`;

function readIdSet(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}

function writeIdSet(key: string, ids: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* private mode etc. */
  }
}

// When this browser first saw each achievement earned (local date), for the
// plan-done screen's "New today" (2026-12-16 review, item 10). Ids seeded on
// a user's first evaluation have no date: history is never "new".
function earnedOnKey(uid: string): string {
  return `pc:ach-earned-on:${uid}`;
}

function readEarnedOn(uid: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(earnedOnKey(uid));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function noteEarnedOn(uid: string, ids: string[], date: string): void {
  const map = readEarnedOn(uid);
  for (const id of ids) map[id] ??= date;
  try {
    localStorage.setItem(earnedOnKey(uid), JSON.stringify(map));
  } catch {
    /* private mode */
  }
}

/**
 * Assembles the shared achievement metric bundle from the stats the app already
 * loads (blunder stats, vault games, profile streaks + rating history) and
 * evaluates every achievement against it.
 */
export function useAchievements(): {
  metrics: AchievementMetrics;
  achievements: EvaluatedAchievement[];
  earned: number;
  total: number;
  isPending: boolean;
  /** Earned ids not yet seen on /achievements (the trophy badge count). */
  unseenIds: string[];
  /** Mark everything earned so far as seen (call from /achievements). */
  markViewed: () => void;
  /** Earned ids this browser first saw earned today (the plan-done "New today" pills). */
  earnedTodayIds: string[];
} {
  const { profile } = useAuth();
  const statsQuery = useBlunderStats();
  const gamesQuery = useGames();
  const scenariosQuery = useEndgameScenarios();
  const totalsQuery = useTrainingTotals();
  const bookDepthQuery = useBookDepthGames();
  const courseQuery = useCourseProgress();

  // Stable key for the preferred-time-controls array so the memo below doesn't
  // re-run on every render (arrays are referentially unstable).
  const prefKey = [...(profile?.preferredTimeControls ?? [])].sort().join(',');

  const metrics = useMemo<AchievementMetrics>(() => {
    const stats = statsQuery.data;
    const games = gamesQuery.data;
    if (!stats) return EMPTY_METRICS;

    // Best net rating gain across any (time-control × platform) series since the
    // user joined — reuses the dashboard's rating-progress computation.
    let ratingGained = 0;
    if (games) {
      const progress = ratingProgressFromGames(games, {
        joinedAt: profile?.createdAt ?? null,
        preferredCategories: profile?.preferredTimeControls ?? [],
      });
      for (const cat of progress) {
        for (const series of cat.series) ratingGained = Math.max(ratingGained, series.delta);
      }
    }

    // Course lessons: every finished course day plus every study chapter.
    let courseDays = 0;
    for (const days of courseQuery.data?.byCourse.values() ?? []) courseDays += days.length;

    const scenarios = scenariosQuery.data ?? [];
    const endgamesRescued = scenarios.filter((s) => s.status === 'passed').length;
    const endgamePlayouts = scenarios.reduce((n, s) => n + s.attempts, 0);
    const scenarioSolved = scenarios.reduce((n, s) => n + s.timesCorrect, 0);
    // Scenarios have no recall floor (a play-out is pass/fail): mastered =
    // through the whole ladder, i.e. srBucket(s) === 'mastered'.
    const scenarioMastered = scenarios.filter((s) => srBucket(s) === 'mastered').length;

    return {
      reviewed: stats.reviewed,
      mastered: stats.mastered,
      totalBlunders: stats.totalBlunders,
      gamesAnalyzed: games?.length ?? 0,
      currentStreakDays: profile?.currentStreakDays ?? 0,
      longestStreakDays: profile?.longestStreakDays ?? 0,
      connectedLichess: profile?.lichessUsername ? 1 : 0,
      connectedChesscom: profile?.chesscomUsername ? 1 : 0,
      ratingGained,
      endgamesRescued,
      usedTrainingFilter: profile?.usedTrainingFilter ? 1 : 0,
      followedInstagram: profile?.followedInstagram ? 1 : 0,
      followedTiktok: profile?.followedTiktok ? 1 : 0,
      followedYoutube: profile?.followedYoutube ? 1 : 0,
      sharesCount: profile?.sharesCount ?? 0,
      referralsCount: profile?.referralsCount ?? 0,
      minutesTrained: totalsQuery.data?.minutes ?? 0,
      activeDays: totalsQuery.data?.activeDays ?? 0,
      openingReviewsOpened: profile?.openingReviewsOpened ?? 0,
      openingSolved: stats.openingSolved,
      openingMastered: stats.openingMastered,
      bookDepthGames: bookDepthQuery.data ?? 0,
      lessonsFinished: courseDays + (profile?.learnChaptersDone.length ?? 0),
      endgamePlayouts,
      endgameSolved: scenarioSolved + stats.endgameSolved,
      endgameMastered: scenarioMastered + stats.endgameMastered,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    statsQuery.data,
    gamesQuery.data,
    scenariosQuery.data,
    totalsQuery.data,
    bookDepthQuery.data,
    courseQuery.data,
    profile?.openingReviewsOpened,
    profile?.learnChaptersDone,
    profile?.currentStreakDays,
    profile?.longestStreakDays,
    profile?.lichessUsername,
    profile?.chesscomUsername,
    profile?.createdAt,
    profile?.usedTrainingFilter,
    profile?.followedInstagram,
    profile?.followedTiktok,
    profile?.followedYoutube,
    profile?.sharesCount,
    profile?.referralsCount,
    prefKey,
  ]);

  const achievements = useMemo(() => evaluateAchievements(metrics), [metrics]);
  const earned = achievements.filter((a) => a.earned).length;

  // Unlock cue: achievements are derived, not stored, so remember which ids
  // this browser has already seen earned and chime for anything new. The
  // first evaluation for a user just seeds the set (no fanfare for history).
  // The set only grows, so a metric that loads late (or a query that fails)
  // can't make an old unlock chime again on the next visit.
  const earnedKey = achievements
    .filter((a) => a.earned)
    .map((a) => a.id)
    .join(',');
  useEffect(() => {
    if (!profile?.id || statsQuery.isPending || totalsQuery.isPending || bookDepthQuery.isPending || courseQuery.isLoading)
      return;
    const storageKey = `pc:ach-seen:${profile.id}`;
    let seen: string[] | null = null;
    try {
      const raw = localStorage.getItem(storageKey);
      seen = raw ? (JSON.parse(raw) as string[]) : null;
    } catch {
      seen = null;
    }
    const now = earnedKey ? earnedKey.split(',') : [];
    const fresh = seen === null ? [] : now.filter((id) => !seen!.includes(id));
    if (fresh.length > 0) {
      playSound('achievement');
      noteEarnedOn(profile.id, fresh, localDate(profile.timezone ?? detectTimezone()));
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify([...new Set([...(seen ?? []), ...now])]));
    } catch {
      /* private mode etc. */
    }
  }, [earnedKey, profile?.id, statsQuery.isPending, totalsQuery.isPending, bookDepthQuery.isPending, courseQuery.isLoading]);

  // Record unlocks server-side for "N% of players" (achievements.rarity).
  // Sent once per id per browser (pc:ach-recorded:<uid>); the server ignores
  // repeats, so another browser or a cleared storage just re-sends.
  useEffect(() => {
    if (!profile?.id || statsQuery.isPending || totalsQuery.isPending || bookDepthQuery.isPending || courseQuery.isLoading)
      return;
    if (gamesQuery.isPending || scenariosQuery.isPending || !earnedKey) return;
    const key = `pc:ach-recorded:${profile.id}`;
    const recorded = readIdSet(key) ?? [];
    const fresh = earnedKey.split(',').filter((id) => !recorded.includes(id));
    if (fresh.length === 0) return;
    void recordAchievements(fresh)
      .then(() => {
        writeIdSet(key, [...new Set([...(readIdSet(key) ?? []), ...fresh])]);
        // AchievementGoldHost asks the server for their gold now.
        window.dispatchEvent(new Event(ACHIEVEMENTS_RECORDED_EVENT));
      })
      .catch((err) => console.warn('[achievements] record failed', err));
  }, [
    earnedKey,
    profile?.id,
    statsQuery.isPending,
    totalsQuery.isPending,
    bookDepthQuery.isPending,
    courseQuery.isLoading,
    gamesQuery.isPending,
    scenariosQuery.isPending,
  ]);

  // Unseen badge. Every metric source must have loaded before comparing,
  // or a late query would briefly look like fresh unlocks.
  const ready =
    !!profile?.id &&
    !statsQuery.isPending &&
    !totalsQuery.isPending &&
    !bookDepthQuery.isPending &&
    !courseQuery.isLoading &&
    !gamesQuery.isPending &&
    !scenariosQuery.isPending;
  const viewedKey = profile?.id ? viewedStorageKey(profile.id) : null;
  const [viewed, setViewed] = useState<string[] | null>(null);
  useEffect(() => {
    if (!viewedKey) return;
    const sync = () => setViewed(readIdSet(viewedKey));
    sync();
    window.addEventListener(VIEWED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(VIEWED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [viewedKey]);

  const markViewed = useCallback(() => {
    if (!viewedKey || !ready) return;
    const stored = readIdSet(viewedKey);
    const now = earnedKey ? earnedKey.split(',') : [];
    if (stored && now.every((id) => stored.includes(id))) return;
    writeIdSet(viewedKey, [...new Set([...(stored ?? []), ...now])]);
    window.dispatchEvent(new Event(VIEWED_EVENT));
  }, [viewedKey, ready, earnedKey]);

  // First evaluation for this user/browser: everything already earned counts
  // as seen, so existing players don't get a badge for their whole history.
  useEffect(() => {
    if (ready && viewedKey && readIdSet(viewedKey) === null) markViewed();
  }, [ready, viewedKey, markViewed]);

  const unseenIds = useMemo(() => {
    if (!ready || !viewed || !earnedKey) return [];
    return earnedKey.split(',').filter((id) => !viewed.includes(id));
  }, [ready, viewed, earnedKey]);

  // Read on render: the chime effect above writes the dates.
  const todayLocal = localDate(profile?.timezone ?? detectTimezone());
  const earnedOn = profile?.id ? readEarnedOn(profile.id) : {};
  const earnedTodayIds = achievements.filter((a) => a.earned && earnedOn[a.id] === todayLocal).map((a) => a.id);

  return {
    metrics,
    achievements,
    earned,
    total: achievements.length,
    isPending: statsQuery.isPending,
    unseenIds,
    markViewed,
    earnedTodayIds,
  };
}
