import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { rpc } from '../lib/api';

/** The endgame lessons finished (/endgames "Learned"), kept on the account (D1 `endgame_lessons_done`). */
export function useLearnedEndgames(): { learned: ReadonlySet<string>; markLearned: (lesson: string) => void } {
  const { user } = useAuth();
  const qc = useQueryClient();
  const userId = user?.id;
  const query = useQuery({
    queryKey: ['endgameLessons', userId],
    queryFn: () => rpc<string[]>('endgameLessons.list'),
    enabled: !!userId,
    staleTime: 5 * 60_000,
  });
  const markLearned = useCallback(
    (lesson: string) => {
      const key = ['endgameLessons', userId];
      qc.setQueryData<string[]>(key, (old) => [...new Set([lesson, ...(old ?? [])])]);
      void rpc('endgameLessons.markDone', { lesson }, { keepalive: true })
        .catch(() => {})
        .finally(() => void qc.invalidateQueries({ queryKey: key }));
    },
    [qc, userId],
  );
  return { learned: new Set(query.data ?? []), markLearned };
}
