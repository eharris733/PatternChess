import { beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { FLAIRS } from '../../../src/lib/flair';
import { RANKS } from '../../../src/lib/knightRanks';
import { BARON_ROLE, linkDiscord, RATING_ROLES, rolesFor, sweepDiscord, syncDiscord, unlinkDiscord, type DiscordEnv } from './discordLink';

const NOW = new Date('2027-01-02T15:00:00.000Z');
const LATER = new Date('2027-01-02T16:00:00.000Z');
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const MOD = 'r-mod';

let db: TestD1;
let env: DiscordEnv;

function addUser(id: string, flair: string | null = null) {
  const t = '2026-11-01T00:00:00.000Z';
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(id, id, `${id.slice(0, 4)}@x.io`, t, t);
  db.sqlite.prepare('INSERT INTO profiles (id, email_unsub_token, referral_code, flair) VALUES (?, ?, ?, ?)').run(id, `${id.slice(0, 8)}-0000-4000-8000-000000000000`, id.slice(0, 8), flair);
}
const baron = (id: string, status: string) =>
  db.sqlite
    .prepare('INSERT INTO supporters (user_id, stripe_customer_id, status, first_supported_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET status = excluded.status')
    .run(id, `cus_${id.slice(0, 4)}`, status, NOW.toISOString());
const link = (id: string) => db.sqlite.prepare('SELECT * FROM discord_links WHERE user_id = ?').get(id) as Record<string, unknown> | undefined;

/** A small Discord: one server, its roles and members. */
function discord(opts: { user?: string; down?: boolean } = {}) {
  const roles = [
    { id: MOD, name: 'Moderator', managed: false },
    { id: 'r-baron', name: BARON_ROLE, managed: false },
    ...RATING_ROLES.map((r, i) => ({ id: `r-band${i}`, name: r.name, managed: false })),
  ];
  const members = new Map<string, string[]>();
  const calls: string[] = [];
  const state = { ...opts, roles, members, calls };
  const reply = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  const f = (async (url: string, init?: RequestInit) => {
    const path = url.replace('https://discord.com/api/v10', '');
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${path}`);
    if (state.down) return reply({ message: 'secret-token' }, 503);
    if (path === '/oauth2/token') return reply({ access_token: 'user-token' });
    if (path === '/oauth2/token/revoke') return reply({});
    if (path === '/users/@me') return reply({ id: state.user ?? '900', username: 'ada' });
    if (path.endsWith('/roles')) {
      if (method === 'GET') return reply(roles);
      const made = JSON.parse(String(init?.body)) as { name: string; permissions: string };
      expect(made.permissions).toBe('0');
      const role = { id: `r-${made.name}`, name: made.name, managed: false };
      roles.push(role);
      return reply(role);
    }
    const id = path.split('/members/')[1];
    if (method === 'PUT') {
      if (!members.has(id)) members.set(id, []);
      return reply({}, 201);
    }
    if (!members.has(id)) return reply({ code: 10007 }, 404);
    if (method === 'PATCH') members.set(id, (JSON.parse(String(init?.body)) as { roles: string[] }).roles);
    return reply({ roles: members.get(id) });
  }) as unknown as typeof fetch;
  const names = (id: string) => (members.get(id) ?? []).map((r) => roles.find((x) => x.id === r)!.name).sort();
  return { f, state, members, calls, names };
}
const connect = (d: ReturnType<typeof discord>, userId = U1) => linkDiscord(env, { userId, code: 'c', redirectUri: 'https://x/cb' }, NOW, d.f);

beforeEach(async () => {
  db = await openTestD1();
  env = { DB: db, DISCORD_BOT_TOKEN: 'bot', DISCORD_CLIENT_SECRET: 's' };
  addUser(U1, 'grinder');
  addUser(U2);
});

describe('roles a player earns', () => {
  const base = { baron: false, everSupported: false, flair: null, positions: 0, activeDays: 0, rating: null };
  it('covers Baron, band, rank and flair', () => {
    expect(rolesFor({ ...base, baron: true, rating: 1400, positions: 400, activeDays: 12, flair: 'theorist' })).toEqual(['Baron', '1400–1799', 'Knight', 'Theorist']);
    expect(rolesFor({ ...base, rating: 999 })).toEqual(['Under 1000', 'Peasant']);
    expect(rolesFor({ ...base, rating: 1800, flair: 'nope' })).toEqual(['1800+', 'Peasant']);
  });
  it('checks the paid flairs', () => {
    expect(rolesFor({ ...base, flair: 'patron' })).toEqual(['Peasant']);
    expect(rolesFor({ ...base, flair: 'early-supporter' })).toEqual(['Peasant']);
    expect(rolesFor({ ...base, flair: 'early-supporter', everSupported: true })).toEqual(['Peasant', 'Early Supporter']);
  });
  it('never shares a name between role kinds or with a staff role', () => {
    const names = [BARON_ROLE, ...RATING_ROLES.map((r) => r.name), ...RANKS.map((r) => r.name), ...FLAIRS.map((f) => f.title), 'Founder', 'Moderator', 'Course Creator'];
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('connecting Discord', () => {
  it('joins the server, gives the roles, unlocks the achievement and revokes the token', async () => {
    baron(U1, 'active');
    const d = discord();
    expect(await connect(d)).toBe('linked');
    expect(d.names('900')).toEqual(['Baron', 'Grinder', 'Peasant']);
    expect(link(U1)).toMatchObject({ discord_id: '900', username: 'ada', in_server: 1, roles: '["Baron","Peasant","Grinder"]' });
    expect(db.sqlite.prepare('SELECT joined_discord FROM profiles WHERE id = ?').get(U1)).toEqual({ joined_discord: 1 });
    expect(d.calls.at(-1)).toBe('POST /oauth2/token/revoke');
    expect(JSON.stringify(link(U1))).not.toContain('user-token');
  });

  it('refuses an account someone else connected', async () => {
    const d = discord();
    await connect(d);
    expect(await connect(d, U2)).toBe('taken');
    expect(link(U2)).toBeUndefined();
  });

  it('moves the roles when the player connects a different account', async () => {
    const d = discord();
    await connect(d);
    d.state.user = '901';
    expect(await connect(d)).toBe('linked');
    expect(d.names('900')).toEqual([]);
    expect(d.names('901')).toEqual(['Grinder', 'Peasant']);
  });
});

describe('keeping the roles in step', () => {
  it('drops a lapsed Baron and a changed flair, and leaves hand-given roles alone', async () => {
    baron(U1, 'active');
    const d = discord();
    await connect(d);
    d.members.get('900')!.push(MOD);
    baron(U1, 'canceled');
    db.sqlite.prepare("UPDATE profiles SET flair = 'theorist' WHERE id = ?").run(U1);
    expect(await sweepDiscord(env, LATER, d.f)).toEqual({ linked: 1, synced: 1, failed: 0 });
    expect(d.names('900')).toEqual(['Moderator', 'Peasant', 'Theorist']);
  });

  it('replaces a self-picked rating band only once it knows the rating', async () => {
    const d = discord();
    await connect(d);
    d.members.get('900')!.push('r-band0');
    await syncDiscord(env, U1, LATER, d.f);
    expect(d.names('900')).toContain('Under 1000');
    db.sqlite
      .prepare("INSERT INTO games (id, user_id, platform, external_game_id, username, opponent, pgn, rated, user_rating, time_category, played_at) VALUES ('g', ?, 'lichess', 'x', 'ada', 'b', '', 1, 1900, 'blitz', ?)")
      .run(U1, NOW.toISOString());
    await syncDiscord(env, U1, LATER, d.f);
    expect(d.names('900')).toEqual(['1800+', 'Grinder', 'Peasant']);
  });

  it('asks Discord nothing while nothing changed, then re-checks after a day', async () => {
    const d = discord();
    await connect(d);
    const before = d.calls.length;
    expect((await sweepDiscord(env, LATER, d.f)).synced).toBe(0);
    expect(d.calls.length).toBe(before);
    expect((await sweepDiscord(env, new Date('2027-01-03T16:00:00.000Z'), d.f)).synced).toBe(1);
  });

  it('notices someone who left and gives the roles back when they return', async () => {
    const d = discord();
    await connect(d);
    d.members.delete('900');
    await syncDiscord(env, U1, LATER, d.f);
    expect(link(U1)).toMatchObject({ in_server: 0, roles: '[]' });
    d.members.set('900', []);
    await sweepDiscord(env, LATER, d.f);
    expect(d.names('900')).toEqual(['Grinder', 'Peasant']);
  });
});

describe('disconnecting', () => {
  it('takes back our roles and forgets the account', async () => {
    const d = discord();
    await connect(d);
    d.members.get('900')!.push(MOD);
    await unlinkDiscord(env, U1, d.f);
    expect(d.names('900')).toEqual(['Moderator']);
    expect(link(U1)).toBeUndefined();
  });

  it('stays connected when Discord is down, without leaking its answer', async () => {
    const d = discord();
    await connect(d);
    d.state.down = true;
    const err = await unlinkDiscord(env, U1, d.f).catch((e: Error) => e);
    expect(String(err)).toContain('503');
    expect(String(err)).not.toContain('secret-token');
    expect(link(U1)).toBeDefined();
  });
});
