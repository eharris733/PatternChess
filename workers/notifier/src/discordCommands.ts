// Slash commands. Discord calls POST /discord/interactions on this Worker;
// every request is signed, and anything unsigned is refused.
//
//   /knight [player]   your knight (or another member's): knight/card.ts
//
// Register changes with `npm run discord:commands`.

import { DISCORD_CLIENT_ID, DISCORD_PUBLIC_KEY } from '../../../src/lib/discord';
import { first } from './db';
import { defaultFetch, DISCORD_API, DiscordError, sendMessage, type Fetch } from './discordApi';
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

/** Drawing takes about a second; past this the player gets the error note instead of an endless "thinking…". */
const CARD_LIMIT_MS = 8_000;
/** Waits before each new try: our edit can reach Discord before it has stored the "thinking…" message (404). */
const RETRY_WAITS_MS = [500, 1_500, 3_000];

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no card within ${ms} ms`)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** Edits are safe to repeat, so anything but a rejected message is tried again. */
async function deliver(send: () => Promise<unknown>, waits: readonly number[]): Promise<void> {
  for (let n = 0; ; n++) {
    try {
      await send();
      return;
    } catch (err) {
      const rejected = err instanceof DiscordError && err.status < 500 && err.status !== 404 && err.status !== 429;
      if (rejected || n >= waits.length) throw err;
      console.warn('[discord] /knight edit failed, trying again', err);
      await new Promise((r) => setTimeout(r, waits[n]));
    }
  }
}

/** Answers a checked interaction; slow work (drawing, upload) goes through `later`. */
export async function answer(db: D1Database, i: Interaction, now: Date, later: (p: Promise<unknown>) => void, f: Fetch = defaultFetch, waits = RETRY_WAITS_MS): Promise<Response> {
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
    deliver(() => sendMessage(f, 'answer /knight', `${DISCORD_API}/webhooks/${DISCORD_CLIENT_ID}/${i.token}/messages/@original`, 'PATCH', message, png), waits);
  const name = nick || user?.global_name || user?.username || 'Player';
  later(
    within(CARD_LIMIT_MS, knightCard(db, link.user_id, name, now))
      .then((card) => edit({ embeds: [card.embed] }, card.png))
      .catch(async (err: unknown) => {
        console.error('[discord] /knight failed', err);
        await edit({ content: "Couldn't draw that knight. Try again in a minute." }).catch((e: unknown) => console.error('[discord] /knight error note failed', e));
      }),
  );
  return reply(5); // "thinking…" until the card replaces it
}

export async function handleInteraction(req: Request, db: D1Database, later: (p: Promise<unknown>) => void, now = new Date()): Promise<Response> {
  const body = await req.text();
  if (!(await isFromDiscord(req, body, now))) return new Response('Bad signature', { status: 401 });
  return answer(db, JSON.parse(body) as Interaction, now, later);
}
