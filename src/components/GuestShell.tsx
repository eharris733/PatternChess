import { Suspense, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { LandingTopBar } from './landing/LandingTopBar';
import { ErrorBoundary } from './ErrorBoundary';

/**
 * The frame for app pages a signed-out visitor may use (today: /play, where a
 * guest plays the first two villains). The public top bar (Log in / Sign up)
 * stands in for the sidebar; nothing here calls a user-scoped RPC.
 */
export function GuestShell({ fallback }: { fallback: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text-primary" data-testid="guest-shell">
      <LandingTopBar />
      <main id="main" className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-10">
          <ErrorBoundary>
            <Suspense fallback={fallback}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
