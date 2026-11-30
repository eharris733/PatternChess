// PostHog proxy (functions/_shared/posthogProxy.ts): the first prefix, kept for
// pages loaded from an older bundle. Ad blockers block it; new pages use /pcs.
export { onPosthogProxy as onRequest } from '../_shared/posthogProxy';
