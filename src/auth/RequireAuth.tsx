import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth';
import { useOnboardingGate } from '../hooks/useOnboardingGate';
import { OnboardingFlow } from '../components/OnboardingFlow';
import { OnboardingEmail } from '../components/OnboardingEmail';
import { useEmailGate } from '../hooks/useEmailGate';
import { useAutoModalTurn } from '../state/autoModalStore';
import { RouteSkeleton } from '../components/RouteSkeleton';
import { AccountLoadError } from '../components/AccountLoadError';
import { OnboardingKnight } from '../components/OnboardingKnight';
import { knightStepDoneHere, needsKnightStep } from '../lib/knightStep';
import { useState } from 'react';

// Routes that bypass the onboarding gate even when it would otherwise fire.
// /profile is essential so the user can fix a typo in their username; the
// dev-only routes shouldn't be blocked by application state.
const ONBOARDING_BYPASS = new Set(['/profile', '/__sandbox', '/__engine-test']);
// The Lichess email step is required, so only the dev routes skip it.
const EMAIL_GATE_BYPASS = new Set(['/__sandbox', '/__engine-test']);
/**
 * What a landing guest (anonymous account, 2026-12-03) may open before it
 * signs up: training, and the free bots. Everything else goes to /training.
 */
const GUEST_ALLOWED = /^\/(training|play)(\/|$)/;

export function RequireAuth() {
  const { session, profile, loading, accountLoad } = useAuth();
  const location = useLocation();
  const guest = !!session?.user.isGuest;
  const gate = useOnboardingGate();
  const emailGate = useEmailGate();
  const emailGated = !EMAIL_GATE_BYPASS.has(location.pathname);
  // A guest has its username already and no email to confirm.
  const showsEmailGate = !!session && !guest && emailGated && emailGate === 'show';
  const showsOnboarding = !!session && !guest && gate === 'show' && !ONBOARDING_BYPASS.has(location.pathname);
  // "Make your knight": once, for accounts made since it shipped, before the questions.
  const [knightDone, setKnightDone] = useState(false);
  const showsKnight =
    !!session &&
    !!profile &&
    !knightDone &&
    !ONBOARDING_BYPASS.has(location.pathname) &&
    needsKnightStep({ guest, avatar: profile.avatar, createdAt: profile.createdAt, doneHere: knightStepDoneHere(profile.id) });
  // A gate is this visit's one auto surface: a reward reveal waits for the
  // next page instead of landing right after it (src/state/autoModalStore.ts).
  useAutoModalTurn('onboarding', showsEmailGate || showsOnboarding || showsKnight);

  // The account won't load: never an endless skeleton, never an empty plan
  // that looks like a new account (2026-12-19 feedback).
  const devRoute = EMAIL_GATE_BYPASS.has(location.pathname);
  if (!devRoute && accountLoad !== 'ok' && !(session && profile)) {
    return accountLoad === 'failed' ? <AccountLoadError /> : <RouteSkeleton retrying />;
  }

  if (loading || (session && !guest && emailGated && emailGate === 'loading')) {
    // The page's skeleton inside the shell, not a full-page "Loading…".
    return <RouteSkeleton />;
  }

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (guest && !GUEST_ALLOWED.test(location.pathname)) {
    return <Navigate to="/training" replace />;
  }

  // Lichess sign-ins add an email first (new accounts: before the import
  // screen; existing ones: once, on their next visit).
  if (showsEmailGate) {
    return <OnboardingEmail />;
  }

  if (showsKnight) {
    return <OnboardingKnight onDone={() => setKnightDone(true)} />;
  }

  if (showsOnboarding) {
    return <OnboardingFlow />;
  }

  return <Outlet />;
}
