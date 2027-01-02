import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { useAuth } from '../auth/useAuth';
import {
  ACHIEVEMENTS_RECORDED_EVENT,
  collectAchievements,
  getAchievementCollectState,
  type AchievementCollectState,
  type AchievementPurse,
} from '../services/db/achievements';
import { useGoldStore } from '../state/goldStore';
import { ACHIEVEMENTS } from '../lib/achievements';
import { track } from '../lib/analytics';
import { GOLD_KEY } from './useGold';

export const ACHIEVEMENTS_READY_KEY = ['achievementsReady'] as const;

const TITLE = new Map(ACHIEVEMENTS.map((a) => [a.id, a.title]));

/** The last collect, for AchievementGoldHost's "+N gold" toast (wherever Collect was pressed). */
export interface CollectedToast {
  gold: number;
  count: number;
  names: string[];
  at: number;
}

export const useCollectedToastStore = create<{ toast: CollectedToast | null; show: (t: CollectedToast) => void; clear: () => void }>((set) => ({
  toast: null,
  show: (toast) => set({ toast }),
  clear: () => set({ toast: null }),
}));

const EMPTY: AchievementCollectState = { ready: [], collected: [] };

/**
 * Achievements you collect (B1, 2027-01-01). An earned achievement waits as
 * "ready to collect" (achievements.ready: the server's own count, so the
 * list is what it will pay) until the player presses Collect on a tile, the
 * dashboard's trophy case, a notice or the toast. `collect` pays through
 * achievements.collect (once per achievement, the server re-checks each),
 * then flies the coins in with the names of what paid.
 *
 * Shared across mounts through the query cache; re-read whenever new
 * unlocks are recorded (useAchievements). Never persisted.
 */
export function useAchievementCollect() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const award = useGoldStore((s) => s.award);
  const showToast = useCollectedToastStore((s) => s.show);
  const key = useMemo(() => [...ACHIEVEMENTS_READY_KEY, user?.id], [user?.id]);
  const q = useQuery({
    queryKey: key,
    queryFn: getAchievementCollectState,
    enabled: !!user,
    staleTime: 60_000,
  });

  useEffect(() => {
    const on = () => void qc.invalidateQueries({ queryKey: ACHIEVEMENTS_READY_KEY });
    window.addEventListener(ACHIEVEMENTS_RECORDED_EVENT, on);
    return () => window.removeEventListener(ACHIEVEMENTS_RECORDED_EVENT, on);
  }, [qc]);

  const [collecting, setCollecting] = useState<ReadonlySet<string>>(new Set());

  const collect = useCallback(
    async (ids: string[]) => {
      const want = ids.filter((id) => !collecting.has(id));
      if (!user || want.length === 0) return;
      setCollecting((s) => new Set([...s, ...want]));
      try {
        const r = await collectAchievements(want);
        const now = Date.now();
        qc.setQueryData<AchievementCollectState>(key, (old) => ({
          ready: r.ready,
          collected: [...r.paid.map((p) => ({ ...p, at: new Date(now).toISOString() })), ...(old?.collected ?? [])],
        }));
        if (r.total > 0) {
          // Biggest first: the toast and the tally name it (audit 4.6).
          const names = [...r.paid].sort((x, y) => y.amount - x.amount).flatMap((p) => TITLE.get(p.id) ?? []);
          award('achievement', r.total, names);
          showToast({ gold: r.total, count: r.paid.length, names, at: now });
          track('achievement_collected', { count: r.paid.length, gold: r.total });
        }
        void qc.invalidateQueries({ queryKey: GOLD_KEY });
      } catch (err) {
        console.warn('[achievements] collect failed', err);
        void qc.invalidateQueries({ queryKey: ACHIEVEMENTS_READY_KEY });
      } finally {
        setCollecting((s) => {
          const next = new Set(s);
          for (const id of want) next.delete(id);
          return next;
        });
      }
    },
    [user, collecting, qc, key, award, showToast],
  );

  const data = q.data ?? EMPTY;
  const readyIds = useMemo(() => new Set(data.ready.map((r) => r.id)), [data.ready]);
  const readyGold = data.ready.reduce((n, r) => n + r.amount, 0);
  return {
    ready: data.ready as AchievementPurse[],
    collected: data.collected,
    readyIds,
    count: data.ready.length,
    readyGold,
    isPending: q.isPending,
    collect,
    collectAll: () => collect(data.ready.map((r) => r.id)),
    /** Ids whose Collect is on its way. */
    collecting,
  };
}
