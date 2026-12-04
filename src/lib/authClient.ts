import { createAuthClient } from 'better-auth/react';
import { anonymousClient, magicLinkClient } from 'better-auth/client/plugins';

/**
 * better-auth client for /api/auth/* (same origin as the SPA, so the session
 * is a first-party httpOnly cookie — nothing to store or refresh here).
 *
 * better-auth 1.7 serves genericOAuth providers (Lichess) through the core
 * `signIn.social` endpoint, so no genericOAuthClient plugin is needed:
 * `authClient.signIn.social({ provider: 'lichess', callbackURL })`.
 *
 * `anonymousClient` (2026-12-03): `authClient.signIn.anonymous()` makes a
 * landing guest (src/services/guestService.ts). Signing in with a provider
 * while a guest moves the guest's games and progress onto the real account
 * (functions/_shared/guestMerge.ts).
 */
export const authClient = createAuthClient({
  baseURL: typeof window !== 'undefined' ? window.location.origin : 'http://localhost',
  fetchOptions: { credentials: 'same-origin' },
  // magicLinkClient: "Email me a sign-in link" (EmailAuthForm, 2026-12-03).
  plugins: [anonymousClient(), magicLinkClient()],
});

/** Lichess sign-ins have no email; better-auth stores `<lichessId>@lichess.invalid`. */
export const LICHESS_PLACEHOLDER_DOMAIN = '@lichess.invalid';
/** Landing guests (anonymous accounts) get `temp-<id>@guest.invalid`. */
export const GUEST_EMAIL_DOMAIN = '@guest.invalid';

export function isLichessPlaceholderEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(LICHESS_PLACEHOLDER_DOMAIN);
}

export function isGuestEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(GUEST_EMAIL_DOMAIN);
}

/** No real address behind this email: a Lichess sign-in or a guest. */
export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return isLichessPlaceholderEmail(email) || isGuestEmail(email);
}
