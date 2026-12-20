import { onboardingInProgress, useGuestOnboardingStore } from '../state/guestOnboardingStore';
import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { LandingTopBar } from '../components/landing/LandingTopBar';
import { AccountDeletedNotice } from '../components/landing/AccountDeletedNotice';
import { LandingHero } from '../components/landing/LandingHero';
import { LandingFooter } from '../components/landing/LandingFooter';
import { UsernameInput } from '../components/landing/UsernameInput';
import { WelcomeBack } from '../components/landing/WelcomeBack';
import { GuestStartStatus } from '../components/landing/GuestStartStatus';
import { SocialProofBadge } from '../components/landing/SocialProofBadge';
import { WhyYouAreStuck } from '../components/landing/WhyYouAreStuck';
import { HowItWorks, HOW_IT_WORKS_STEPS } from '../components/landing/HowItWorks';
import { AboutCreator } from '../components/landing/AboutCreator';
import { Testimonials } from '../components/landing/Testimonials';
import { WeeklyLeaderboard } from '../components/landing/WeeklyLeaderboard';
import { useGuestStart } from '../hooks/useGuestStart';
import { useLandingView } from '../hooks/useLandingView';
import { trackDemoSubmit, trackLeadReturn } from '../services/funnelService';
import { isReturningPlayer } from '../lib/returningPlayer';
import { readWinBackParams, stripWinBackParams } from '../lib/winBack';
import type { DemoPlatform } from '../services/landingDemoService';
import { useT } from '../i18n/useT';
import { useForceDefaultTheme } from '../state/themeStore';
import { useHead } from '../seo/useHead';
import { SITE_DESCRIPTION } from '../seo/siteMeta';
import {
  organizationJsonLd,
  websiteJsonLd,
  softwareApplicationJsonLd,
  howToJsonLd,
} from '../seo/jsonLd';

export function LandingRoute() {
  const { session, loading } = useAuth();
  // Typing a username starts a guest training session (2026-12-03); the old
  // 5-game demo + plan preview is gone (useGuestStart).
  const guest = useGuestStart();
  const t = useT();
  useForceDefaultTheme();
  useHead({
    title: 'PatternChess — Stop procrastinating your improvement',
    description: SITE_DESCRIPTION,
    canonical: '/',
    jsonLd: [
      organizationJsonLd(),
      websiteJsonLd(),
      softwareApplicationJsonLd(),
      howToJsonLd(
        'How to build a daily chess-improvement habit with PatternChess',
        'Import your games, let Stockfish find your blunders, then train a few every day on a four-rep spaced-repetition ladder while you keep playing.',
        HOW_IT_WORKS_STEPS.map((s) => ({ name: s.title, text: s.body })),
      ),
    ],
  });
  // Records a single (human-gated) landing_view per session. Safe to call before
  // the auth/session early-returns below — the effect no-ops for signed-in users
  // since they're redirected away, and it only fires once per browser session.
  useLandingView();

  // Win-back link (`?u=&p=&src=`, see src/lib/winBack.ts): prefill the
  // username and re-run the demo so the returning lead lands on their own
  // blunders. Deferred a tick and cancelled on cleanup so StrictMode's
  // mount/unmount/mount runs it once (the demo hook aborts on unmount).
  const [winBack] = useState(() =>
    typeof window === 'undefined' ? null : readWinBackParams(window.location.search),
  );
  const runGuest = guest.run;
  // Signed in here before (and not on a win-back link): Sign in comes first.
  const [hasAccount] = useState(() => !winBack && isReturningPlayer());
  const [returning, setReturning] = useState(hasAccount);
  const [platform, setPlatform] = useState<DemoPlatform>(winBack?.platform ?? 'lichess');

  // An error lands under the form: scroll only as far as needed, so the
  // username field stays on screen to fix the name.
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (guest.status !== 'error') return;
    const el = resultRef.current;
    if (!el || typeof window === 'undefined') return;
    if (el.getBoundingClientRect().bottom <= window.innerHeight) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
  }, [guest.status]);
  useEffect(() => {
    if (!winBack || loading || session) return;
    const t = window.setTimeout(() => {
      stripWinBackParams();
      trackLeadReturn(winBack.source, winBack.platform, winBack.username);
      if (runGuest({ platform: winBack.platform, username: winBack.username })) {
        trackDemoSubmit(winBack.platform, winBack.username);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [winBack, loading, session, runGuest]);

  // Keep rendering the page while the session check is in flight: the client
  // render replaces the prerendered HTML (createRoot), so returning null here
  // blanked the whole landing page, social proof included, until
  // /api/auth/get-session answered. A signed-in visitor is redirected as soon
  // as the session resolves.
  // A guest picks up where it left off; useGuestStart navigates itself while
  // it is still setting the new guest up.
  if (session && !loading) {
    if (!session.user.isGuest) return <Navigate to="/dashboard" replace />;
    if (guest.status === 'idle') {
      return <Navigate to={onboardingInProgress(useGuestOnboardingStore.getState()) ? '/start' : '/training'} replace />;
    }
  }

  return (
    <div className="min-h-screen bg-bg text-text-primary font-sans">
      <LandingTopBar />
      <AccountDeletedNotice />
      <main id="main" className="scroll-mt-20">
        <LandingHero>
          <div className="flex flex-col gap-8 max-w-3xl">
            {returning ? (
              <WelcomeBack onNew={() => setReturning(false)} />
            ) : (
              <div className="flex flex-col items-start gap-4">
                <div className="w-full">
                  <UsernameInput
                    loading={guest.status === 'checking' || guest.status === 'starting'}
                    platform={platform}
                    onPlatformChange={setPlatform}
                    initialUsername={winBack?.username}
                    onSubmit={(p, username) => {
                      if (guest.run({ platform: p, username })) trackDemoSubmit(p, username);
                    }}
                  />
                </div>
                {hasAccount && (
                  <button
                    type="button"
                    className="min-h-11 text-base text-text-primary underline underline-offset-2"
                    onClick={() => {
                      guest.reset();
                      setReturning(true);
                    }}
                  >
                    {t('common.back')}
                  </button>
                )}
              </div>
            )}
            <div ref={resultRef} className="scroll-mt-24 empty:hidden">
              <GuestStartStatus
                guest={guest}
                onUseAlternative={(alt) => {
                  setPlatform(alt.platform);
                  if (guest.run(alt)) trackDemoSubmit(alt.platform, alt.username);
                }}
              />
            </div>
          </div>
        </LandingHero>
        <SocialProofBadge />
        <Testimonials />
        <WeeklyLeaderboard />
        <HowItWorks />
        <WhyYouAreStuck />
        <AboutCreator />
      </main>
      <LandingFooter />
    </div>
  );
}
