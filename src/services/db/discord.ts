import { rpc } from '../../lib/api';

/** The connected Discord account (functions/_shared/rpc/discord.ts). */
export interface DiscordStatus {
  username: string;
  inServer: boolean;
  /** Server roles PatternChess gave them, as named on Discord. */
  roles: string[];
  /** New ranks are posted in the server. */
  announce: boolean;
}

export const getDiscordStatus = () => rpc<DiscordStatus | null>('discord.status');
export const setDiscordAnnounce = (announce: boolean) => rpc<{ ok: boolean }>('discord.setAnnounce', { announce });
export const disconnectDiscord = () => rpc<{ ok: boolean }>('discord.disconnect');
