import { first, run, type AppEnv } from '../db';
import { badRequest, RpcError, userRpc, type RpcRegistry } from './core';

/**
 * The connected Discord account (/profile). Connecting is a redirect
 * (functions/api/discord); the roles are handled by the notifier Worker.
 */
export interface DiscordStatus {
  username: string;
  inServer: boolean;
  /** The server roles PatternChess gave them. */
  roles: string[];
  /** New ranks are posted in the server (the player's switch). */
  announce: boolean;
}

/** Gives a connected player their current roles now. Best effort: the hourly run catches what this misses. */
export async function requestDiscordSync(env: Pick<AppEnv, 'NOTIFIER'>, userId: string): Promise<void> {
  try {
    await env.NOTIFIER?.syncDiscord?.(userId);
  } catch (e) {
    console.error('[discord] sync request failed', e instanceof Error ? e.message : e);
  }
}

export const handlers: RpcRegistry = {
  /** The caller's connected Discord account, or null. */
  'discord.status': userRpc(async (ctx): Promise<DiscordStatus | null> => {
    const row = await first<{ username: string; in_server: boolean; roles: string[]; announce: boolean }>(
      ctx.db,
      'SELECT username, in_server, roles, announce FROM discord_links WHERE user_id = ?',
      [ctx.user.id],
      'discord_links',
    );
    return row ? { username: row.username, inServer: row.in_server, roles: row.roles, announce: row.announce } : null;
  }),

  /** Turns the rank-up posts on or off. */
  'discord.setAnnounce': userRpc<{ announce?: unknown }>(async (ctx, args) => {
    if (typeof args.announce !== 'boolean') throw badRequest('announce must be true or false');
    await run(ctx.db, 'UPDATE discord_links SET announce = ? WHERE user_id = ?', [args.announce, ctx.user.id]);
    return { ok: true };
  }),

  /** Takes the roles back and forgets the account; fails (still connected) when Discord can't be reached. */
  'discord.disconnect': userRpc(async (ctx) => {
    const res = await ctx.env.NOTIFIER?.unlinkDiscord?.(ctx.user.id);
    if (!res?.ok) throw new RpcError(502, 'discord_unavailable', "Discord didn't answer");
    return { ok: true };
  }),
};
