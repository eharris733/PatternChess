import { DISCORD_CLIENT_ID } from '../../../src/lib/discord';
import { getSessionUser } from '../../_shared/auth';
import type { AppEnv } from '../../_shared/db';
import { redirectTo, stateCookie } from '../../_shared/discordOAuth';

/**
 * GET /api/discord/connect: /profile's "Connect Discord". Sends the signed-in
 * player to Discord's approval screen; callback.ts takes them back. This links
 * an account, it is never a way to sign in.
 */
export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const user = await getSessionUser(request, env);
  if (!user || user.isGuest) return redirectTo('/login?next=%2Fprofile%23discord');
  const url = new URL(request.url);
  const state = crypto.randomUUID();
  const to = new URL('https://discord.com/oauth2/authorize');
  to.search = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    response_type: 'code',
    scope: 'identify guilds.join',
    redirect_uri: `${url.origin}/api/discord/callback`,
    state,
    prompt: 'consent',
  }).toString();
  return redirectTo(to.toString(), stateCookie(url, `${state}.${user.id}`, 600));
};
