import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { supabaseService, type JourneyState } from '../services/supabaseService';
import { awardGold, useGoldStore } from '../state/goldStore';
import { detectTimezone, localDate } from '../services/streakService';
import { GOLD_KEY } from './useGold';
import { setMyLook } from './useMyLook';
import { track } from '../lib/analytics';

export const JOURNEY_KEY = ['journey'] as const;

/**
 * The knight's journey (journey.state; never persisted, it changes with every
 * jump). Writes go through `apply`, which puts the server's answer in the
 * cache and the gold chip, so the map never shows a guess.
 */
/** Journey reads whose `paid` purses already flew (the cached object is shared by every mount). */
const celebratedReads = new WeakSet<object>();

export function useJourney() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const sync = useGoldStore((s) => s.syncBalance);
  const key = [...JOURNEY_KEY, user?.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => supabaseService.getJourneyState(),
    enabled: !!user,
    staleTime: 30_000,
  });
  // The Baron welcome purse, once, as a coin: once per read that paid it,
  // however many components mount this hook on that cached read.
  useEffect(() => {
    if (!q.data || celebratedReads.has(q.data)) return;
    celebratedReads.add(q.data);
    for (const p of q.data.paid) awardGold(p.reason, p.amount);
    sync(q.data.gold);
  }, [q.data, sync]);
  // The busts (sidebar, profile) follow what the armory shows.
  useEffect(() => {
    if (q.data) setMyLook(qc, user?.id, q.data.items, q.data.hiddenSlots);
  }, [q.data, qc, user?.id]);

  const apply = useCallback(
    (s: JourneyState) => {
      qc.setQueryData(key, (old: unknown) => ({ ...(old as object), ...s, paid: [] }));
      sync(s.gold);
      void qc.invalidateQueries({ queryKey: GOLD_KEY });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, sync, user?.id],
  );
  return { ...q, apply };
}

/** Collects estate rent once a day after training (journey.collectRent), as a coin. */
export function useRentClaim(enabled: boolean): void {
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const uid = user?.id;
  const tz = profile?.timezone ?? detectTimezone();
  useEffect(() => {
    if (!uid || !enabled) return;
    const day = localDate(tz);
    const k = `pc:rent:${uid}:${day}`;
    try {
      if (localStorage.getItem(k)) return;
    } catch {
      return;
    }
    supabaseService
      .collectRent(day)
      .then((gold) => {
        if (gold <= 0) return;
        try {
          localStorage.setItem(k, '1');
        } catch {
          /* private mode */
        }
        awardGold('rent', gold);
        track('rent_collected', { gold });
        void qc.invalidateQueries({ queryKey: JOURNEY_KEY });
      })
      .catch(() => {
        /* the next visit retries */
      });
  }, [uid, enabled, tz, qc]);
}
