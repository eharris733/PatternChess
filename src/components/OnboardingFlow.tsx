import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useOnboardingStore } from '../state/onboardingStore';
import { OnboardingConnect } from './OnboardingConnect';
import { TrainingSkeleton } from './training/TrainingSkeleton';
import { useT } from '../i18n/useT';

/**
 * New-user onboarding (2026-12-03): just the connect step. Once a username is
 * set, the player goes straight to /training, which shows the import as it
 * runs and starts the first position on its own (FirstImportScreen). The old
 * question steps (OnboardingSteps) are gone from the web; most new players
 * now arrive as landing guests and skip this entirely.
 */
export function OnboardingFlow() {
  const t = useT();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const dismiss = useOnboardingStore((s) => s.dismiss);
  const hasUsername = !!(profile?.lichessUsername || profile?.chesscomUsername);
  useEffect(() => {
    if (!hasUsername) return;
    dismiss();
    // A set focus ({}) skips the /training picker: straight into the import screen.
    navigate('/training', { replace: true, state: {} });
  }, [hasUsername, dismiss, navigate]);
  return hasUsername ? <TrainingSkeleton label={t('train.loadingPosition')} /> : <OnboardingConnect />;
}
