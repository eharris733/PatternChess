// Slash commands. Discord calls POST /discord/interactions on this Worker;
// every request is signed, and anything unsigned is refused.
//
//   /knight [player]   your knight (or another member's): knight/card.ts
//
// Register changes with `npm run discord:commands`.

import { DISCORD_CLIENT_ID, DISCORD_PUBLIC_KEY } from '../../../src/lib/discord';
import { first } from './db';
import { defaultFetch, DISCORD_API, sendMessage, type Fetch } from './discordApi';
import { knightCard } from './knight/card';

const EPHEMERAL = 64;
/** Signed requests older than this are refused (replays). */
const MAX_AGE_S = 300;

interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
}
interface Interaction {
  type: number;
  token: string;
  member?: { nick?: string | null; user: DiscordUser };
  data?: {
    name: string;
    options?: Array<{ name: string; value: string }>;
    resolved?: { users?: Record<string, DiscordUser>; members?: Record<string, { nick?: string | null }> };
  };
}

const bytes = (hex: string): Uint8Array => new Uint8Array((hex.match(/../g) ?? []).map((b) => parseInt(b, 16)));

export async function isFromDiscord(req: Request, body: string, now: Date, publicKey = DISCORD_PUBLIC_KEY): Promise<boolean> {
  const signature = req.headers.get('X-Signature-Ed25519') ?? '';
  const timestamp = req.headers.get('X-Signature-Timestamp') ?? '';
  if (!/^[0-9a-f]{128}$/i.test(signature) || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > MAX_AGE_S) return false;
  const key = await crypto.subtle.importKey('raw', bytes(publicKey), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, key, bytes(signature), new TextEncoder().encode(timestamp + body));
}

const reply = (type: number, data?: object) => Response.json({ type, data });
const whisper = (content: string) => reply(4, { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } });

/** Answers a checked interaction; slow work (drawing, upload) goes through `later`. */
export async function answer(db: D1Database, i: Interaction, now: Date, later: (p: Promise<unknown>) => void, f: Fetch = defaultFetch): Promise<Response> {
  if (i.type === 1) return reply(1);
  const me = i.member?.user;
  if (i.type !== 2 || i.data?.name !== 'knight' || !me) return whisper("I don't know that command.");

  const other = i.data.options?.find((o) => o.name === 'player')?.value;
  const id = other ?? me.id;
  const user = other ? i.data.resolved?.users?.[other] : me;
  const nick = other ? i.data.resolved?.members?.[other]?.nick : i.member?.nick;
  const link = await first<{ user_id: string }>(db, 'SELECT user_id FROM discord_links WHERE discord_id = ?', [id]);
  if (!link) {
    return whisper(
      id === me.id
        ? 'Connect your PatternChess account to show your knight: https://patternchess.com/profile#discord'
        : `<@${id}> hasn't connected a PatternChess account yet.`,
    );
  }

  const edit = (message: object, png?: Uint8Array) =>
    sendMessage(f, 'answer /knight', `${DISCORD_API}/webhooks/${DISCORD_CLIENT_ID}/${i.token}/messages/@original`, 'PATCH', message, png);
  later(
    knightCard(db, link.user_id, nick || user?.global_name || user?.username || 'Player', now)
      .then((card) => edit({ embeds: [card.embed] }, card.png))
      .catch(async (err: unknown) => {
        console.error('[discord] /knight failed', err);
        await edit({ content: "Couldn't draw that knight. Try again in a minute." }).catch(() => undefined);
      }),
  );
  return reply(5); // "thinking…" until the card replaces it
}

export async function handleInteraction(req: Request, db: D1Database, later: (p: Promise<unknown>) => void, now = new Date()): Promise<Response> {
  const body = await req.text();
  if (!(await isFromDiscord(req, body, now))) return new Response('Bad signature', { status: 401 });
  return answer(db, JSON.parse(body) as Interaction, now, later);
}
