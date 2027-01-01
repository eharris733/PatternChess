// Connected Discord accounts: the server roles follow PatternChess.
//
//   linkDiscord     Pages' /api/discord/callback hands over the OAuth code; the
//                   account is saved, added to the server and given its roles.
//   syncDiscord     one player now (a new flair, a new Baron).
//   sweepDiscord    the hourly run: everyone whose roles should change (rank,
//                   rating, a lapsed Baron), plus a daily re-check.
//   unlinkDiscord   takes our roles back, then forgets the account.
//
// Roles: Baron, rating band, knight rank and flair, matched by name and created
// when missing (no permissions). Only roles recorded in `discord_links.roles`
// are ever removed, so a role a moderator gave by hand stays. The one exception
// is the rating band, which replaces a self-picked one.
//
// The bot token and client secret live only in this Worker. A player's Discord
// token is used once (who are you, join the server) and revoked, never stored.

import { currentRating, type RatedGameRow } from '../../../src/bots/playerStrength';
import { DISCORD_CLIENT_ID } from '../../../src/lib/discord';
import { flairById } from '../../../src/lib/flair';
import { rankFor } from '../../../src/lib/knightRanks';
import { all, first, run } from './db';
import { allForUsers } from './facts/batch';
import { playersWithPerks } from './facts/lesson';

const API = 'https://discord.com/api/v10';
const GUILD_ID = '1588379209284460738';
const TIMEOUT_MS = 10_000;
/** Most members one hourly run touches on Discord; the rest wait an hour. */
export const SWEEP_LIMIT = 50;
const RECHECK_MS = 24 * 3600_000;
/** Discord error codes: not a member of the server / no such user. */
const NOT_THERE = new Set([10007, 10013]);

export const BARON_ROLE = 'Baron';
export const RATING_ROLES = [
  { below: 1000, name: 'Under 1000' },
  { below: 1400, name: '1000–1399' },
  { below: 1800, name: '1400–1799' },
  { below: Infinity, name: '1800+' },
] as const;
const RATING_NAMES: ReadonlySet<string> = new Set(RATING_ROLES.map((r) => r.name));

export interface DiscordEnv {
  DB: D1Database;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_CLIENT_SECRET?: string;
}

export type LinkStatus = 'linked' | 'taken' | 'failed';

interface LinkRow {
  user_id: string;
  discord_id: string;
  in_server: number;
  roles: string;
  synced_at: string | null;
}

export class DiscordError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
    what: string,
  ) {
    super(`Discord answered ${status}${code ? ` (${code})` : ''} to ${what}`);
  }
}

type Fetch = typeof fetch;
const defaultFetch: Fetch = (input, init) => fetch(input, init);

/** Calls Discord. `what` names the call in errors, which never carry a token or the response body. */
async function call<T>(f: Fetch, what: string, path: string, auth: string, init: { method?: string; json?: unknown } = {}): Promise<T | null> {
  const res = await f(`${API}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: auth,
      'User-Agent': 'DiscordBot (https://patternchess.com, 1.0)',
      ...(init.json === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: init.json === undefined ? undefined : JSON.stringify(init.json),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    let code: number | null = null;
    try {
      code = (JSON.parse(text) as { code?: number }).code ?? null;
    } catch {
      /* not JSON */
    }
    throw new DiscordError(res.status, code, what);
  }
  return text ? (JSON.parse(text) as T) : null;
}

// --- what a player should hold --------------------------------------------------

export interface RoleFacts {
  baron: boolean;
  everSupported: boolean;
  flair: string | null;
  positions: number;
  activeDays: number;
  /** The rating their own site shows, null without rated games. */
  rating: number | null;
}

/** The role names these facts earn, in a fixed order. */
export function rolesFor(f: RoleFacts): string[] {
  const out: string[] = [];
  if (f.baron) out.push(BARON_ROLE);
  const rating = f.rating;
  if (rating != null) out.push(RATING_ROLES.find((b) => rating < b.below)!.name);
  out.push(rankFor(f).current.name);
  const flair = flairById(f.flair);
  // Flair is picked in the browser; the paid ones are checked here.
  const paidOnly = (flair?.id === 'patron' && !f.baron) || (flair?.id === 'early-supporter' && !f.baron && !f.everSupported);
  if (flair && !paidOnly) out.push(flair.title);
  return out;
}

export async function loadRoles(db: D1Database, ids: readonly string[], now: Date): Promise<Map<string, string[]>> {
  const [players, games, barons] = await Promise.all([
    allForUsers<{ id: string; flair: string | null; positions: number; days: number; ever: number }>(
      db,
      ids,
      (ph) => `SELECT p.id, p.flair,
                      coalesce(sum(t.blunders_attempted), 0) AS positions,
                      count(DISTINCT CASE WHEN t.blunders_correct > 0 THEN t.local_date END) AS days,
                      EXISTS (SELECT 1 FROM supporters s WHERE s.user_id = p.id AND s.first_supported_at IS NOT NULL) AS ever
                 FROM profiles p
                 LEFT JOIN training_sessions t ON t.user_id = p.id
                WHERE p.id IN (${ph})
                GROUP BY p.id`,
    ),
    allForUsers<RatedGameRow & { user_id: string }>(
      db,
      ids,
      (ph) => `SELECT user_id, platform, category, user_rating, played_at FROM (
                 SELECT user_id, platform, time_category AS category, user_rating, played_at,
                        row_number() OVER (PARTITION BY user_id ORDER BY played_at DESC) AS n
                   FROM games
                  WHERE rated = 1 AND user_rating IS NOT NULL AND platform IN ('lichess', 'chess.com') AND user_id IN (${ph})
               ) WHERE n <= 100`,
    ),
    playersWithPerks(db, ids, now),
  ]);
  const byUser = new Map<string, RatedGameRow[]>();
  for (const g of games) byUser.set(g.user_id, [...(byUser.get(g.user_id) ?? []), g]);
  return new Map(
    players.map((p) => [
      p.id,
      rolesFor({
        baron: barons.has(p.id),
        everSupported: Boolean(p.ever),
        flair: p.flair,
        positions: p.positions,
        activeDays: p.days,
        rating: currentRating(byUser.get(p.id) ?? [])?.siteRating ?? null,
      }),
    ]),
  );
}

// --- applying them ----------------------------------------------------------------

/** The server's roles by name, read once per run; a missing one is created without permissions. */
class Guild {
  private ids: Map<string, string> | null = null;
  constructor(
    private f: Fetch,
    private auth: string,
  ) {}

  private async load(): Promise<Map<string, string>> {
    if (!this.ids) {
      const roles = await call<Array<{ id: string; name: string; managed: boolean }>>(this.f, 'list roles', `/guilds/${GUILD_ID}/roles`, this.auth);
      this.ids = new Map((roles ?? []).filter((r) => !r.managed).map((r) => [r.name, r.id]));
    }
    return this.ids;
  }

  async idOf(name: string): Promise<string | undefined> {
    return (await this.load()).get(name);
  }

  async ensure(name: string): Promise<string> {
    const ids = await this.load();
    let id = ids.get(name);
    if (!id) {
      const made = await call<{ id: string }>(this.f, 'create role', `/guilds/${GUILD_ID}/roles`, this.auth, {
        method: 'POST',
        json: { name, permissions: '0', mentionable: false, hoist: false },
      });
      id = made!.id;
      ids.set(name, id);
    }
    return id;
  }

  /** Sets one member's PatternChess roles; false when they aren't in the server. */
  async apply(discordId: string, before: readonly string[], want: readonly string[]): Promise<boolean> {
    const path = `/guilds/${GUILD_ID}/members/${discordId}`;
    let member: { roles: string[] } | null;
    try {
      member = await call<{ roles: string[] }>(this.f, 'read member', path, this.auth);
    } catch (err) {
      if (err instanceof DiscordError && err.code != null && NOT_THERE.has(err.code)) return false;
      throw err;
    }
    const drop = new Set(before);
    if (want.some((n) => RATING_NAMES.has(n))) for (const n of RATING_NAMES) drop.add(n);
    const next = new Set(member!.roles);
    for (const name of drop) {
      const id = want.includes(name) ? undefined : await this.idOf(name);
      if (id) next.delete(id);
    }
    for (const name of want) next.add(await this.ensure(name));
    const same = next.size === member!.roles.length && member!.roles.every((r) => next.has(r));
    if (!same) await call(this.f, 'set member roles', path, this.auth, { method: 'PATCH', json: { roles: [...next] } });
    return true;
  }
}

const parseRoles = (json: string): string[] => JSON.parse(json) as string[];
const LINK_COLUMNS = 'user_id, discord_id, in_server, roles, synced_at';
const linkOf = (db: D1Database, userId: string) => first<LinkRow>(db, `SELECT ${LINK_COLUMNS} FROM discord_links WHERE user_id = ?`, [userId]);

async function syncOne(db: D1Database, guild: Guild, link: LinkRow, want: readonly string[], now: Date): Promise<boolean> {
  const there = await guild.apply(link.discord_id, parseRoles(link.roles), want);
  await run(db, 'UPDATE discord_links SET in_server = ?, roles = ?, synced_at = ? WHERE user_id = ? AND discord_id = ?', [
    there,
    JSON.stringify(there ? want : []),
    now.toISOString(),
    link.user_id,
    link.discord_id,
  ]);
  return there;
}

const botAuth = (env: DiscordEnv) => `Bot ${env.DISCORD_BOT_TOKEN}`;

/** Gives one connected player their current roles; false when not connected or not in the server. */
export async function syncDiscord(env: DiscordEnv, userId: string, now = new Date(), f: Fetch = defaultFetch): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN) return false;
  const link = await linkOf(env.DB, userId);
  if (!link) return false;
  const want = (await loadRoles(env.DB, [userId], now)).get(userId) ?? [];
  return syncOne(env.DB, new Guild(f, botAuth(env)), link, want, now);
}

export interface SweepResult {
  linked: number;
  synced: number;
  failed: number;
}

export async function sweepDiscord(env: DiscordEnv, now = new Date(), f: Fetch = defaultFetch): Promise<SweepResult> {
  const links = await all<LinkRow>(env.DB, `SELECT ${LINK_COLUMNS} FROM discord_links ORDER BY synced_at`);
  const out: SweepResult = { linked: links.length, synced: 0, failed: 0 };
  if (!links.length || !env.DISCORD_BOT_TOKEN) return out;
  const wants = await loadRoles(env.DB, links.map((l) => l.user_id), now);
  const stale = new Date(now.getTime() - RECHECK_MS).toISOString();
  const changed = (l: LinkRow) => l.in_server === 1 && JSON.stringify(wants.get(l.user_id) ?? []) !== l.roles;
  const due = [...links.filter(changed), ...links.filter((l) => !changed(l) && (!l.in_server || !l.synced_at || l.synced_at < stale))];
  const guild = new Guild(f, botAuth(env));
  let lastError: unknown;
  for (const link of due.slice(0, SWEEP_LIMIT)) {
    try {
      await syncOne(env.DB, guild, link, wants.get(link.user_id) ?? [], now);
      out.synced++;
    } catch (err) {
      out.failed++;
      lastError = err;
      // Rate limited, or the bot lost its access: the rest would fail too.
      if (err instanceof DiscordError && [401, 403, 429].includes(err.status)) break;
    }
  }
  if (lastError && out.synced === 0) throw lastError;
  return out;
}

/** Takes back the roles we gave and forgets the account. Throws (and keeps the row) when Discord can't be reached. */
export async function unlinkDiscord(env: DiscordEnv, userId: string, f: Fetch = defaultFetch): Promise<void> {
  const link = await linkOf(env.DB, userId);
  if (!link) return;
  const roles = parseRoles(link.roles);
  if (roles.length) await new Guild(f, botAuth(env)).apply(link.discord_id, roles, []);
  await run(env.DB, 'DELETE FROM discord_links WHERE user_id = ?', [userId]);
}

export async function linkDiscord(
  env: DiscordEnv,
  input: { userId: string; code: string; redirectUri: string },
  now = new Date(),
  f: Fetch = defaultFetch,
): Promise<LinkStatus> {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CLIENT_SECRET) throw new Error('Discord linking is not configured');
  const oauth = (path: string, fields: Record<string, string>) =>
    f(`${API}/oauth2/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET!, ...fields }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  const res = await oauth('token', { grant_type: 'authorization_code', code: input.code, redirect_uri: input.redirectUri });
  if (!res.ok) throw new DiscordError(res.status, null, 'token exchange');
  const { access_token: token } = (await res.json()) as { access_token: string };

  try {
    const me = (await call<{ id: string; username: string }>(f, 'read user', '/users/@me', `Bearer ${token}`))!;
    const owner = await first<{ user_id: string }>(env.DB, 'SELECT user_id FROM discord_links WHERE discord_id = ?', [me.id]);
    if (owner && owner.user_id !== input.userId) return 'taken';
    const old = await linkOf(env.DB, input.userId);
    if (old && old.discord_id !== me.id) await unlinkDiscord(env, input.userId, f);
    const saved = await run(
      env.DB,
      `INSERT INTO discord_links (user_id, discord_id, username) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET username = excluded.username WHERE discord_id = excluded.discord_id
       ON CONFLICT (discord_id) DO NOTHING`,
      [input.userId, me.id, me.username],
    );
    if (!saved.changes) return 'taken';
    // Connected from here on: whatever fails below, the hourly run tries again.
    try {
      await call(f, 'join server', `/guilds/${GUILD_ID}/members/${me.id}`, botAuth(env), { method: 'PUT', json: { access_token: token } });
    } catch (err) {
      console.error('[discord] join failed', err);
    }
    try {
      if (await syncDiscord(env, input.userId, now, f)) {
        await run(env.DB, 'UPDATE profiles SET joined_discord = 1 WHERE id = ? AND joined_discord = 0', [input.userId]);
      }
    } catch (err) {
      console.error('[discord] first sync failed', err);
    }
    return 'linked';
  } finally {
    await oauth('token/revoke', { token, token_type_hint: 'access_token' }).catch(() => undefined);
  }
}
