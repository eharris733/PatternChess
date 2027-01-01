import { getSessionUser } from '../../_shared/auth';
import type { AppEnv } from '../../_shared/db';
import { redirectTo, stateCookie, stateMatches } from '../../_shared/discordOAuth';

/**
 * GET /api/discord/callback: back from Discord's approval screen. The notifier
 * Worker holds the Discord secrets, so it swaps the code, saves the account and
 * gives the roles (workers/notifier/src/discordLink.ts). Always ends on
 * /profile?discord=connected|taken|failed|cancelled.
 */
export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const url = new URL(request.url);
  const back = (result: string) => redirectTo(`/profile?discord=${result}#discord`, stateCookie(url, '', 0));
  const user = await getSessionUser(request, env);
  if (!user || user.isGuest || !stateMatches(request, url.searchParams.get('state'), user.id)) return back('failed');
  const code = url.searchParams.get('code');
  if (!code) return back(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'failed');
  if (!env.NOTIFIER?.linkDiscord) return back('failed');
  try {
    const { status } = await env.NOTIFIER.linkDiscord({ userId: user.id, code, redirectUri: `${url.origin}/api/discord/callback` });
    return back(status === 'linked' ? 'connected' : status);
  } catch (e) {
    console.error('[discord] link failed', e instanceof Error ? e.message : e);
    return back('failed');
  }
};
