// Registers the server's slash commands and points Discord at the notifier
// Worker (which must be deployed first: Discord calls it to check).
//   DISCORD_BOT_TOKEN from .env.local; `npm run discord:commands`
import { readFileSync } from 'node:fs';
import { DISCORD_CLIENT_ID } from '../../src/lib/discord.ts';
import { call, GUILD_ID } from '../../workers/notifier/src/discordApi.ts';

const token = /^\s*DISCORD_BOT_TOKEN\s*=\s*["']?([^"'\s]+)/m.exec(readFileSync('.env.local', 'utf8'))?.[1];
if (!token) throw new Error('DISCORD_BOT_TOKEN is not in .env.local');

const USER = 6;
const COMMANDS = [
  {
    name: 'knight',
    description: 'Show your PatternChess knight, or another player’s',
    options: [{ name: 'player', description: 'Whose knight (yours when empty)', type: USER, required: false }],
  },
];

await call(fetch, 'set the interactions URL', '/applications/@me', `Bot ${token}`, {
  method: 'PATCH',
  json: { interactions_endpoint_url: 'https://email.patternchess.com/discord/interactions' },
});
const made = await call<Array<{ name: string }>>(fetch, 'register commands', `/applications/${DISCORD_CLIENT_ID}/guilds/${GUILD_ID}/commands`, `Bot ${token}`, { method: 'PUT', json: COMMANDS });
console.log('registered:', made?.map((c) => `/${c.name}`).join(', '));
