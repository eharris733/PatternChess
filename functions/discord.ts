import { DISCORD_URL } from '../src/lib/discord';
import { getSessionUser } from './_shared/auth';
import { run, type AppEnv } from './_shared/db';

/**
 * patternchess.com/discord: the short link to the Discord server (welcome
 * email, bios). A signed-in player also gets the "Join the Discord"
 * achievement, the same click-through rule as its tile. Nothing here ever
 * blocks the redirect.
 */
export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  try {
    const user = await getSessionUser(request, env);
    if (user) await markJoinedDiscord(env.DB, user.id);
  } catch (e) {
    console.error('[discord] mark joined failed', e instanceof Error ? e.message : e);
  }
  return new Response(null, { status: 302, headers: { Location: DISCORD_URL, 'Cache-Control': 'no-store' } });
};

export async function markJoinedDiscord(db: D1Database, userId: string): Promise<void> {
  await run(db, 'UPDATE profiles SET joined_discord = 1 WHERE id = ? AND joined_discord = 0', [userId]);
}
