import { useCallback, useEffect, useMemo, useRef } from 'react';
import { awardGold } from '../state/goldStore';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService, type CourseProgress, type LessonPlace } from '../services/supabaseService';
import { detectTimezone, localDate } from '../services/streakService';
import { costlyExitGames } from '../chess/openingDeviation';
import { classifyEndgameType, type EndgameType } from '../chess/endgameType';
import { recommendCourses, type CourseRecommendation, type OpeningStat } from '../lib/courseRecommend';
import { loadLesson } from '../lib/courseLessons';
import type { Course } from '../lib/courseCatalog';
import { AVAILABLE_COURSES } from '../lib/courses';
import { clearCoursePlanDeclined, coursePlanDeclined, markCoursePlanDeclined } from '../lib/coursePlanAsk';
import type { DayDone } from '../lib/coursePacing';
import { useOpeningInsight, useMotifInsight } from './useInsights';
import { COURSE_PROGRESS_KEY, useCourseProgress } from './useCourseProgress';
import { useOpeningDeviations } from './useOpeningDeviations';
import { useTrainableEndgameScenarios } from './useEndgameScenarios';

export { COURSE_PROGRESS_KEY, useCourseProgress } from './useCourseProgress';

/** The player's local date (YYYY-MM-DD), stored with each finished lesson for the plan's lesson step. */
export function useCourseToday(): string {
  const { profile } = useAuth();
  return localDate(profile?.timezone ?? detectTimezone());
}

export function useCompleteCourseDay() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { slug: string; day: number; localDate: string }) =>
      supabaseService.completeCourseDay(v.slug, v.day, v.localDate),
    onSuccess: async (days: DayDone[], v) => {
      const key = [...COURSE_PROGRESS_KEY, user?.id];
      // A lesson finished for the first time paid its gold on the server; show the coin.
      const before = qc.getQueryData<CourseProgress>(key)?.byCourse.get(v.slug) ?? [];
      if (!before.some((d) => d.day === v.day)) awardGold('course');
      // A read that started before the save would put the old list back.
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<CourseProgress>(key, (old) => {
        const byCourse = new Map(old?.byCourse ?? []);
        byCourse.set(v.slug, days);
        const places = new Map(old?.places ?? []);
        places.delete(v.slug);
        return { focus: old?.focus ?? null, byCourse, places };
      });
      void qc.invalidateQueries({ queryKey: key });
    },
  });
}

const PLACE_SAVE_MS = 1200;

/**
 * Saves the place inside a lesson as it's played: at once in the cached
 * progress (the plan shows it), to the account shortly after, and right away
 * when the page is left. Off for a finished lesson.
 */
export function useSaveLessonPlace(slug: string, enabled: boolean) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const waiting = useRef<{ slug: string; place: LessonPlace } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userId = user?.id;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const w = waiting.current;
    waiting.current = null;
    // The next move saves again, so a failed write costs at most a few moves.
    if (w) void supabaseService.saveLessonPlace(w.slug, w.place).catch(() => {});
  }, []);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const save = useCallback(
    (place: LessonPlace) => {
      if (!enabled || !userId) return;
      const key = [...COURSE_PROGRESS_KEY, userId];
      const now = qc.getQueryData<CourseProgress>(key)?.places?.get(slug);
      if (now && now.day === place.day && now.found > place.found) return; // an earlier chapter, played again
      const kept = { ...place, videoAt: place.videoAt ?? (now?.day === place.day ? now.videoAt : null) ?? null };
      qc.setQueryData<CourseProgress>(key, (old) =>
        old ? { ...old, places: new Map(old.places ?? []).set(slug, kept) } : old,
      );
      waiting.current = { slug, place: kept };
      if (!timer.current) timer.current = setTimeout(flush, PLACE_SAVE_MS);
    },
    [enabled, flush, qc, slug, userId],
  );
  /** The lesson is done: nothing left to save. */
  const drop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    waiting.current = null;
  }, []);
  return { save, drop };
}

/** Follow a course (or `null` to stop); the plan and the dashboard ask read it from the progress query. */
export function useSetCourseFocus() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string | null) => {
      // Taking a course out is remembered, so starting its next lesson won't put it back;
      // adding one (by hand or by starting a lesson) forgets that.
      const before = qc.getQueryData<CourseProgress>([...COURSE_PROGRESS_KEY, user?.id])?.focus ?? null;
      if (slug) clearCoursePlanDeclined(user?.id, slug);
      else if (before) markCoursePlanDeclined(user?.id, before);
      return supabaseService.setCourseFocus(slug);
    },
    onSuccess: (focus) => {
      qc.setQueryData<CourseProgress>([...COURSE_PROGRESS_KEY, user?.id], (old) => ({
        focus,
        byCourse: old?.byCourse ?? new Map(),
        places: old?.places ?? new Map(),
      }));
    },
  });
}

/** A supporter-only lesson's video segment + takeaway (enable only for supporters on an open day). */
export function useCourseDayContent(slug: string, day: number, enabled: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['courses', 'day', slug, day, user?.id],
    queryFn: () => supabaseService.getCourseDayContent(slug, day),
    enabled: !!user && enabled,
    staleTime: 60 * 60_000,
    retry: false,
  });
}

/** Tactic blunders per phase (shares the cached stat rows). */
function usePhaseCounts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['insights', 'phaseCounts', user?.id],
    queryFn: () => supabaseService.getBlunderPhaseCounts(),
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
}

/** "Recommended for you": the top 3 available courses for this player's games. */
export function useCourseRecommendations(courses: readonly Course[] = AVAILABLE_COURSES): {
  recommendations: CourseRecommendation[];
  isPending: boolean;
} {
  const openings = useOpeningInsight();
  const deviations = useOpeningDeviations();
  const motifs = useMotifInsight();
  const phases = usePhaseCounts();
  const scenarios = useTrainableEndgameScenarios();
  const progress = useCourseProgress();

  const isPending = openings.isPending || motifs.isPending || phases.isPending;
  const recommendations = useMemo(() => {
    if (isPending || courses.length === 0) return [];
    const costly = new Map<string, number>();
    for (const s of deviations.data ?? []) costly.set(`${s.family}|${s.color}`, costlyExitGames(s));
    const openingStats: OpeningStat[] = (openings.data?.rows ?? []).map((r) => ({
      family: r.family,
      color: r.userColor,
      games: r.games,
      costlyExits: r.userColor ? (costly.get(`${r.family}|${r.userColor}`) ?? 0) : 0,
    }));
    let endgameTypeCounts: Partial<Record<EndgameType, number>> | undefined;
    if (scenarios.data && scenarios.data.length > 0) {
      endgameTypeCounts = {};
      for (const s of scenarios.data) {
        if (s.retiredAt) continue;
        const t = classifyEndgameType(s.startFen);
        endgameTypeCounts[t] = (endgameTypeCounts[t] ?? 0) + 1;
      }
    }
    const finished = new Set<string>();
    for (const c of courses) {
      if ((progress.data?.byCourse.get(c.slug)?.length ?? 0) >= c.days.length) finished.add(c.slug);
    }
    return recommendCourses(courses, {
      openings: openingStats,
      motifCounts: motifs.data?.counts ?? {},
      motifTagged: motifs.data?.tagged,
      phaseCounts: phases.data ?? { opening: 0, middlegame: 0, endgame: 0 },
      endgameTypeCounts,
      finished,
    });
  }, [isPending, courses, deviations.data, openings.data, scenarios.data, progress.data, motifs.data, phases.data]);

  return { recommendations, isPending };
}

/** A day's interactive lesson (src/generated/course-lessons/<slug>.json), or null for a watch-only day. */
export function useCourseLesson(slug: string | null | undefined) {
  return useQuery({
    queryKey: ['courses', 'lesson', slug],
    queryFn: () => loadLesson(slug!),
    enabled: !!slug,
    staleTime: Infinity,
  });
}

/**
 * Starting a lesson follows its course (2026-12-30): the first move found (or
 * the lesson finished) puts the course in the daily plan, once per visit,
 * unless the player took it out before (`coursePlanDeclined`). It replaces
 * whatever course was followed: the plan holds the course you're playing.
 */
export function useFollowOnStart(slug: string | null) {
  const { user } = useAuth();
  const progress = useCourseProgress();
  const setFocus = useSetCourseFocus();
  const done = useRef(false);
  useEffect(() => {
    done.current = false;
  }, [slug]);
  const focus = progress.data?.focus ?? null;
  const ready = !progress.isPending;
  return useCallback(() => {
    if (!slug || done.current || !ready) return;
    done.current = true;
    if (focus === slug || coursePlanDeclined(user?.id, slug)) return;
    setFocus.mutate(slug);
  }, [slug, focus, ready, user?.id, setFocus]);
}
