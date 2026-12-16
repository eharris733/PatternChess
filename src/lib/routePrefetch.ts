import { quietImport } from './staleChunkReload';

/**
 * Fetch the code for the pages a new player opens next while they drill
 * (onboarding overhaul, item 9), so the first visit to Today, Openings or
 * Endgames doesn't wait on a chunk. The imports name the same modules as the
 * `lazy()` routes in App.tsx, so Vite serves both from one chunk.
 */
const ROUTE_IMPORTS: Record<string, () => Promise<unknown>> = {
  '/dashboard': () => import('../routes/DashboardRoute'),
  '/training': () => import('../routes/TrainingRoute'),
  '/openings': () => import('../routes/OpeningsRoute'),
  '/endgames': () => import('../routes/EndgamesRoute'),
  '/play': () => import('../routes/PlayHubRoute'),
};

export type PrefetchPath = keyof typeof ROUTE_IMPORTS;

const started = new Set<string>();

function whenIdle(run: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (ric) ric(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

/** Prefetch these routes' code once each, when the browser is idle. Never throws. */
export function prefetchRoutes(paths: string[]): void {
  const todo = paths.filter((p) => ROUTE_IMPORTS[p] && !started.has(p));
  if (todo.length === 0) return;
  todo.forEach((p) => started.add(p));
  whenIdle(() => {
    // One at a time, so a drill's own requests never queue behind several chunks.
    void todo.reduce<Promise<unknown>>((chain, p) => chain.then(() => quietImport(ROUTE_IMPORTS[p])), Promise.resolve());
  });
}
