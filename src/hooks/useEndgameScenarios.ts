import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { getPracticeEndgames } from '../services/practiceEndgames';
import { scanForScenarios } from '../services/endgameScenarioService';
import { isTrainableScenario, type EndgameScenarioWithSeverity } from '../models/endgameScenario';

/**
 * Dropped-endgame scenarios, shared between /endgames and the dashboard card
 * (same query key = one scan feeds both). The scan upserts to Supabase, so the
 * staleTime keeps remounts from re-running it back to back.
 */
export function useEndgameScenarios() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['endgameScenarios', user?.id],
    queryFn: scanForScenarios,
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
}

const trainableOnly = (rows: EndgameScenarioWithSeverity[]) => rows.filter(isTrainableScenario);

/**
 * The scenarios offered for training (`isTrainableScenario`): /endgames, the
 * daily plan, the dashboard card and courses. Achievements read every row
 * through `useEndgameScenarios` so nothing earned disappears.
 */
export function useTrainableEndgameScenarios() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['endgameScenarios', user?.id],
    queryFn: scanForScenarios,
    enabled: !!user,
    staleTime: 5 * 60_000,
    select: trainableOnly,
  });
}

/** The built-in practice endgames with the player's progress (src/services/practiceEndgames.ts). */
export function usePracticeEndgames() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['endgamePractice', user?.id],
    queryFn: getPracticeEndgames,
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
}
