import { rpc } from '../../lib/api';

/** The connected Discord account (functions/_shared/rpc/discord.ts). */
export interface DiscordStatus {
  username: string;
  inServer: boolean;
  /** Server roles PatternChess gave them, as named on Discord. */
  roles: string[];
}

export const getDiscordStatus = () => rpc<DiscordStatus | null>('discord.status');
export const disconnectDiscord = () => rpc<{ ok: boolean }>('discord.disconnect');
