import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { questionsDone } from '../lib/accountOnboarding';
import { useGuestOnboardingStore } from '../state/guestOnboardingStore';
import { useOnboardingStore } from '../state/onboardingStore';
import { TrainingSkeleton } from './training/TrainingSkeleton';
import { useT } from '../i18n/useT';

/**
 * A signed-in player with no games yet (2026-12-19). A direct sign-up goes
 * through the same /start questions as a landing guest, after a "Where do you
 * play?" screen when there is no username (a Lichess sign-in already has one).
 * An account that answered them goes to /training, which shows the import.
 */
export function OnboardingFlow() {
  const t = useT();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const dismiss = useOnboardingStore((s) => s.dismiss);
  const beginAccount = useGuestOnboardingStore((s) => s.beginAccount);
  useEffect(() => {
    if (!profile) return;
    const known = profile.lichessUsername
      ? { platform: 'lichess' as const, username: profile.lichessUsername }
      : profile.chesscomUsername
        ? { platform: 'chesscom' as const, username: profile.chesscomUsername }
        : null;
    if (known && questionsDone(profile)) {
      dismiss();
      // A set focus ({}) skips the /training picker: straight into the import screen.
      navigate('/training', { replace: true, state: {} });
      return;
    }
    beginAccount(profile.id, known);
    navigate('/start', { replace: true });
  }, [profile, dismiss, navigate, beginAccount]);
  return <TrainingSkeleton label={t('common.loading')} />;
}
