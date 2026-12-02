import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { LandingTopBar } from '../components/landing/LandingTopBar';
import { AccountDeletedNotice } from '../components/landing/AccountDeletedNotice';
import { LandingHero } from '../components/landing/LandingHero';
import { LandingFooter } from '../components/landing/LandingFooter';
import { UsernameInput } from '../components/landing/UsernameInput';
import { DemoResult } from '../components/landing/DemoResult';
import { SocialProofBadge } from '../components/landing/SocialProofBadge';
import { WhyYouAreStuck } from '../components/landing/WhyYouAreStuck';
import { HowItWorks, HOW_IT_WORKS_STEPS } from '../components/landing/HowItWorks';
import { AboutCreator } from '../components/landing/AboutCreator';
import { Testimonials } from '../components/landing/Testimonials';
import { WeeklyLeaderboard } from '../components/landing/WeeklyLeaderboard';
import { useDemoAnalysis } from '../hooks/useDemoAnalysis';
import { useLandingView } from '../hooks/useLandingView';
import { trackDemoSubmit, trackLeadReturn } from '../services/funnelService';
import { readWinBackParams, stripWinBackParams } from '../lib/winBack';
import { needsScrollIntoView } from '../lib/demoFlow';
import type { DemoPlatform } from '../services/landingDemoService';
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
  const demo = useDemoAnalysis();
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
  const runDemo = demo.run;
  const [platform, setPlatform] = useState<DemoPlatform>(winBack?.platform ?? 'lichess');

  // The plan lands below the fold: bring it into view once it is ready, unless
  // the visitor is already looking at it. An error only scrolls as far as it
  // must, so the username field stays on screen to fix the name.
  const resultRef = useRef<HTMLDivElement>(null);
  const showResult = useCallback((force: boolean, block: ScrollLogicalPosition = 'start') => {
    const el = resultRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    if (!force) {
      const needed =
        block === 'start' ? needsScrollIntoView(rect.top, window.innerHeight) : rect.bottom > window.innerHeight;
      if (!needed) return;
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block });
  }, []);
  useEffect(() => {
    if (demo.status === 'success' || demo.status === 'no-blunders') showResult(false);
    else if (demo.status === 'error') showResult(false, 'nearest');
  }, [demo.status, showResult]);
  useEffect(() => {
    if (!winBack || loading || session) return;
    const t = window.setTimeout(() => {
      stripWinBackParams();
      trackLeadReturn(winBack.source, winBack.platform, winBack.username);
      if (runDemo({ platform: winBack.platform, username: winBack.username })) {
        trackDemoSubmit(winBack.platform, winBack.username);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [winBack, loading, session, runDemo]);

  // Keep rendering the page while the session check is in flight: the client
  // render replaces the prerendered HTML (createRoot), so returning null here
  // blanked the whole landing page, social proof included, until
  // /api/auth/get-session answered. A signed-in visitor is redirected as soon
  // as the session resolves.
  if (session && !loading) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-screen bg-bg text-text-primary font-sans">
      <LandingTopBar />
      <AccountDeletedNotice />
      <main id="main" className="scroll-mt-20">
        <LandingHero>
          <div className="flex flex-col gap-8 max-w-3xl">
            <UsernameInput
              loading={demo.status === 'loading'}
              platform={platform}
              onPlatformChange={setPlatform}
              initialUsername={winBack?.username}
              planFor={demo.result && !demo.isSample ? demo.input : null}
              onRepeat={() => showResult(true)}
              onSubmit={(p, username) => {
                if (demo.run({ platform: p, username })) trackDemoSubmit(p, username);
              }}
            />
            <div ref={resultRef} className="scroll-mt-24 empty:hidden">
              <DemoResult
                demo={demo}
                onUseAlternative={(alt) => {
                  setPlatform(alt.platform);
                  if (demo.run(alt)) trackDemoSubmit(alt.platform, alt.username);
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
