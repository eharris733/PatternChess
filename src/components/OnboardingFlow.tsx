import { useAuth } from '../auth/useAuth';
import { OnboardingConnect } from './OnboardingConnect';
import { OnboardingSteps } from './onboarding/OnboardingSteps';

/**
 * New-user onboarding flow. Picks the sub-step from live profile state:
 * - no linked account yet  → connect step (enter usernames + game-type prefs)
 * - account linked         → the multi-step onboarding while sync runs
 *                            (biggest blunder, questions, commitment, reveal)
 */
export function OnboardingFlow() {
  const { profile } = useAuth();
  const hasUsername = !!(profile?.lichessUsername || profile?.chesscomUsername);
  return hasUsername ? <OnboardingSteps /> : <OnboardingConnect />;
}
