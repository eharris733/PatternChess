import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { GuestShell } from './components/GuestShell';
import { GuestAppShell } from './components/guest/GuestAppShell';
import { useAuth } from './auth/useAuth';
import { useGuestOnboardingStore } from './state/guestOnboardingStore';
import { peekPlanResume } from './lib/guestLink';
import { RequireAuth } from './auth/RequireAuth';
// Public routes are eager: they are prerendered to static HTML, so React should
// render over that markup immediately without a Suspense fallback flash.
import { LandingRoute } from './routes/LandingRoute';
import { LoginRoute } from './routes/LoginRoute';
import { ForgotPasswordRoute } from './routes/ForgotPasswordRoute';
import { ResetPasswordRoute } from './routes/ResetPasswordRoute';
import { TermsRoute } from './routes/TermsRoute';
import { PrivacyRoute } from './routes/PrivacyRoute';
import { AboutRoute } from './routes/AboutRoute';
import { FaqRoute } from './routes/FaqRoute';
import { EventsRoute } from './routes/EventsRoute';
import { MomentsRoute } from './routes/MomentsRoute';
import { WatchRoute } from './routes/WatchRoute';
import { SupporterRoute } from './routes/SupporterRoute';
import { BlogIndex } from './routes/BlogIndex';
import { BlogPost } from './routes/BlogPost';
import { NotFoundRoute } from './routes/NotFoundRoute';
import { useFeature } from './hooks/useFeature';
import type { Feature } from './lib/features';
import { RouteSkeleton } from './components/RouteSkeleton';

// /p (shared puzzles) is public but not prerendered, and it is the only eager
// route that pulls in chessground; lazy-loading it keeps the board library
// out of the landing-page bundle.
const CourseDemoRoute = lazy(() =>
  import('./routes/CourseDemoRoute').then((m) => ({ default: m.CourseDemoRoute })),
);
const PuzzleRoute = lazy(() => import('./routes/PuzzleRoute').then((m) => ({ default: m.PuzzleRoute })));
// The onboarding questions after the landing username (2026-12-16).
const StartRoute = lazy(() => import('./routes/StartRoute').then((m) => ({ default: m.StartRoute })));

// Gated app routes are lazy: they sit behind auth (a brief fallback is fine) and
// carry the heavy code — recharts (analytics), training-engine glue — that we
// want out of the initial bundle the public pages load.
const DashboardRoute = lazy(() =>
  import('./routes/DashboardRoute').then((m) => ({ default: m.DashboardRoute })),
);
const TrainingRoute = lazy(() =>
  import('./routes/TrainingRoute').then((m) => ({ default: m.TrainingRoute })),
);
const VaultRoute = lazy(() => import('./routes/VaultRoute').then((m) => ({ default: m.VaultRoute })));
const ProfileRoute = lazy(() =>
  import('./routes/ProfileRoute').then((m) => ({ default: m.ProfileRoute })),
);
const AchievementsRoute = lazy(() =>
  import('./routes/AchievementsRoute').then((m) => ({ default: m.AchievementsRoute })),
);
const ArticleRoute = lazy(() => import('./routes/ArticleRoute').then((m) => ({ default: m.ArticleRoute })));
const CoursesRoute = lazy(() => import('./routes/CoursesRoute').then((m) => ({ default: m.CoursesRoute })));
const CourseDayRoute = lazy(() =>
  import('./routes/CourseDayRoute').then((m) => ({ default: m.CourseDayRoute })),
);
const LeaderboardsRoute = lazy(() =>
  import('./routes/LeaderboardsRoute').then((m) => ({ default: m.LeaderboardsRoute })),
);
const JourneyRoute = lazy(() => import('./routes/JourneyRoute'));
const GameReviewRoute = lazy(() => import('./routes/GameReviewRoute').then((m) => ({ default: m.GameReviewRoute })));
const PlayHubRoute = lazy(() => import('./routes/PlayHubRoute').then((m) => ({ default: m.PlayHubRoute })));
const StoryMapRoute = lazy(() => import('./routes/StoryMapRoute').then((m) => ({ default: m.StoryMapRoute })));
const BotGameRoute = lazy(() => import('./routes/BotGameRoute').then((m) => ({ default: m.BotGameRoute })));
const EndgamesRoute = lazy(() =>
  import('./routes/EndgamesRoute').then((m) => ({ default: m.EndgamesRoute })),
);
const OpeningsRoute = lazy(() =>
  import('./routes/OpeningsRoute').then((m) => ({ default: m.OpeningsRoute })),
);
const EndgameLessonRoute = lazy(() =>
  import('./routes/EndgameLessonRoute').then((m) => ({ default: m.EndgameLessonRoute })),
);
const StudyCourseRoute = lazy(() =>
  import('./routes/StudyCourseRoute').then((m) => ({ default: m.StudyCourseRoute })),
);
const AnalyticsRoute = lazy(() =>
  import('./routes/AnalyticsRoute').then((m) => ({ default: m.AnalyticsRoute })),
);
const SandboxRoute = lazy(() =>
  import('./routes/SandboxRoute').then((m) => ({ default: m.SandboxRoute })),
);
const EngineTestRoute = lazy(() =>
  import('./routes/EngineTestRoute').then((m) => ({ default: m.EngineTestRoute })),
);

/** Old /achievements?tab=leaderboards links: leaderboards have their own route now. */
/** Unreleased features (src/lib/features.ts): admins only, everyone else lands on the dashboard. */
function Gated({ feature, children }: { feature: Feature; children: ReactNode }) {
  return useFeature(feature) ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

/** /baron is the Baron page's short name; keeps ?checkout= and friends. */
function BaronRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/supporter${search}`} replace />;
}

/** Old /learn/:slug/:chapter? links: the studies are courses now (/courses/study/...). */
function LearnStudyRedirect() {
  const { slug = '', chapter } = useParams();
  return <Navigate to={`/courses/study/${slug}${chapter ? `/${chapter}` : ''}`} replace />;
}

function AchievementsOrLeaderboards() {
  const { search } = useLocation();
  if (new URLSearchParams(search).get('tab') === 'leaderboards') return <Navigate to="/leaderboards" replace />;
  return <AchievementsRoute />;
}

/** While a lazy page loads: the page's skeleton, never a centred "Loading…". */
function RouteFallback() {
  return <RouteSkeleton />;
}

/** App pages a signed-out visitor may open: the Play hub, both pathways and their first games. */
const GUEST_PATHS = /^\/play(\/|$)/;

/**
 * The signed-in app frame (sidebar + RequireAuth's gates). A signed-out
 * visitor on a guest path gets the public frame instead of the login
 * redirect; signed-in players always get the app frame, gates included.
 */
function AppLayout() {
  const { session, loading } = useAuth();
  const { pathname } = useLocation();
  // A real account has nothing left of the guest onboarding.
  const realUser = !!session && !session.user.isGuest;
  useEffect(() => {
    if (!realUser) return;
    const s = useGuestOnboardingStore.getState();
    // Its own questions, still open, stay (a direct sign-up, 2026-12-19).
    if (s.userId === session?.user.id && !s.finished) return;
    if (s.username || s.userId) s.clear();
  }, [realUser, session?.user.id]);
  if (!loading && !session && GUEST_PATHS.test(pathname)) return <GuestShell fallback={<RouteFallback />} />;
  // A landing guest (anonymous account) trains in a slim frame of its own.
  // While the session loads, a tab that started a guest (and isn't coming
  // back from signing up) keeps that frame, so a reload never flashes the
  // full sidebar (2026-12-16).
  const onboarding = useGuestOnboardingStore.getState();
  const likelyGuest = loading && onboarding.started && !onboarding.userId && !peekPlanResume();
  if (session?.user.isGuest || likelyGuest) {
    return (
      <GuestAppShell>
        <Suspense fallback={<RouteFallback />}>
          <RequireAuth />
        </Suspense>
      </GuestAppShell>
    );
  }
  return (
    <AppShell>
      <Suspense fallback={<RouteFallback />}>
        <RequireAuth />
      </Suspense>
    </AppShell>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingRoute />} />
      <Route path="/login" element={<LoginRoute />} />
      <Route
        path="/start"
        element={
          <Suspense fallback={<RouteFallback />}>
            <StartRoute />
          </Suspense>
        }
      />
      <Route path="/forgot-password" element={<ForgotPasswordRoute />} />
      <Route path="/reset-password" element={<ResetPasswordRoute />} />
      <Route path="/terms" element={<TermsRoute />} />
      <Route path="/privacy" element={<PrivacyRoute />} />
      <Route path="/about" element={<AboutRoute />} />
      <Route path="/faq" element={<FaqRoute />} />
      <Route path="/events" element={<EventsRoute />} />
      <Route path="/moments" element={<MomentsRoute />} />
      <Route path="/watch" element={<WatchRoute />} />
      <Route path="/supporter" element={<SupporterRoute />} />
      <Route path="/baron" element={<BaronRedirect />} />
      <Route path="/blog" element={<BlogIndex />} />
      <Route path="/blog/:slug" element={<BlogPost />} />
      <Route
        path="/c/:slug"
        element={
          <Suspense fallback={<RouteFallback />}>
            <CourseDemoRoute />
          </Suspense>
        }
      />
      <Route
        path="/p"
        element={
          <Suspense fallback={<RouteFallback />}>
            <PuzzleRoute />
          </Suspense>
        }
      />
      <Route element={<AppLayout />}>
        <Route path="/dashboard" element={<DashboardRoute />} />
        <Route path="/training" element={<TrainingRoute />} />
        <Route path="/vault" element={<VaultRoute />} />
        <Route path="/endgames" element={<EndgamesRoute />} />
        <Route path="/endgames/lesson/:theme" element={<EndgameLessonRoute />} />
        <Route path="/play" element={<PlayHubRoute />} />
        {/* Checkham City left Play on 2027-01-01 (the campaign is The Lord of the Board); old links land on /play. */}
        <Route path="/play/checkham-city" element={<Navigate to="/play" replace />} />
        <Route path="/play/lord-of-the-board" element={<StoryMapRoute />} />
        <Route path="/play/:botId" element={<BotGameRoute />} />
        <Route path="/review/:gameId" element={<GameReviewRoute />} />
        <Route path="/openings" element={<OpeningsRoute />} />
        {/* The game-replay review was removed (2026-10-03); old links land on /openings. */}
        <Route path="/openings/review/*" element={<Navigate to="/openings" replace />} />
        {/* The /learn library became the "Studies" on /courses (2026-12-16). */}
        <Route path="/learn" element={<Navigate to="/courses" replace />} />
        <Route path="/learn/:slug/:chapter?" element={<LearnStudyRedirect />} />
        <Route path="/profile" element={<ProfileRoute />} />
        <Route path="/leaderboards" element={<LeaderboardsRoute />} />
        <Route path="/journey" element={<JourneyRoute />} />
        <Route path="/rewards" element={<Navigate to="/journey" replace />} />
        {/* The path lives on the dashboard since 2026-12-19; emails still link here. */}
        <Route path="/path" element={<Navigate to="/dashboard#path" replace />} />
        <Route path="/path/:slug" element={<Gated feature="path"><ArticleRoute /></Gated>} />
        <Route path="/courses" element={<CoursesRoute />} />
        <Route path="/courses/study/:slug/:chapter?" element={<Gated feature="studies"><StudyCourseRoute /></Gated>} />
        <Route path="/courses/:slug/:day?" element={<CourseDayRoute />} />
        <Route path="/achievements" element={<AchievementsOrLeaderboards />} />
        <Route path="/analytics" element={<AnalyticsRoute />} />
        <Route path="/__sandbox" element={<SandboxRoute />} />
        <Route path="/__engine-test" element={<EngineTestRoute />} />
      </Route>
      <Route path="*" element={<NotFoundRoute />} />
    </Routes>
  );
}
