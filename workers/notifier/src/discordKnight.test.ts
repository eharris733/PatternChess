import { beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { postWinners, updateLiveBoard, weekStart } from './discordBoards';
import { answer, isFromDiscord } from './discordCommands';
import { announceRanks } from './discordRanks';

const HOOK = 'https://discord.com/api/webhooks/1/secret';
const WED = new Date('2027-01-06T15:00:00.000Z');
const MON = new Date('2027-01-11T00:10:00.000Z');
const ADA = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const CAT = '33333333-3333-4333-8333-333333333333';

let db: TestD1;
const sql = (q: string, ...p: Array<string | number | null>) => db.sqlite.prepare(q).run(...p);

function addUser(id: string, lichess: string | null) {
  const t = '2026-11-01T00:00:00.000Z';
  sql('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)', id, 'Real Name', `${id.slice(0, 4)}@x.io`, t, t);
  sql('INSERT INTO profiles (id, email_unsub_token, referral_code, lichess_username) VALUES (?, ?, ?, ?)', id, `${id.slice(0, 8)}-0000-4000-8000-000000000000`, id.slice(0, 8), lichess);
}
const connect = (id: string, discordId: string) => sql("INSERT INTO discord_links (user_id, discord_id, username, in_server, roles) VALUES (?, ?, 'x', 1, '[]')", id, discordId);
let n = 0;
/** One session of `solved` positions. */
const train = (id: string, at: string, solved: number) =>
  sql('INSERT INTO training_sessions (id, user_id, started_at, ended_at, local_date, blunders_attempted, blunders_correct) VALUES (?, ?, ?, ?, ?, ?, ?)', `s${n++}`, id, at, at, at.slice(0, 10), solved, solved);
/** Enough days and positions for Knight (350 over 12 days). */
const makeKnight = (id: string) => {
  for (let d = 1; d <= 12; d++) train(id, `2026-12-${String(d).padStart(2, '0')}T12:00:00.000Z`, 30);
};
const rankOf = (id: string) => (db.sqlite.prepare('SELECT rank FROM discord_links WHERE user_id = ?').get(id) as { rank: number | null }).rank;

/** Records every message; `status` makes Discord refuse. */
function discord(status = 200, code = 0) {
  const sent: Array<{ method: string; url: string; message: any; png: Uint8Array | null }> = [];
  const state = { status, code };
  const f = (async (url: string, init: RequestInit) => {
    let message: unknown = null;
    let png: Uint8Array | null = null;
    if (init.body instanceof FormData) {
      message = JSON.parse(String(init.body.get('payload_json')));
      png = new Uint8Array(await (init.body.get('files[0]') as Blob).arrayBuffer());
    } else if (init.body) message = JSON.parse(String(init.body));
    sent.push({ method: init.method!, url, message, png });
    return state.status >= 400 ? new Response(JSON.stringify({ code: state.code }), { status: state.status }) : new Response(JSON.stringify({ id: `m${sent.length}`, channel_id: 'c1' }));
  }) as unknown as typeof fetch;
  return { f, sent, state };
}
const PNG = [0x89, 0x50, 0x4e, 0x47];

beforeEach(async () => {
  db = await openTestD1();
  addUser(ADA, 'ada_l');
  addUser(BOB, 'bob_b');
  addUser(CAT, null);
  connect(ADA, '900');
});

describe('signed requests', () => {
  it('accepts only a fresh request signed by the key', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const hex = (b: ArrayBuffer) => Buffer.from(b).toString('hex');
    const key = hex((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    const ts = String(WED.getTime() / 1000);
    const sig = hex(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(`${ts}{"type":1}`)));
    const req = (signature: string, t = ts) => new Request('https://x/', { method: 'POST', headers: { 'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': t } });
    expect(await isFromDiscord(req(sig), '{"type":1}', WED, key)).toBe(true);
    expect(await isFromDiscord(req(sig), '{"type":2}', WED, key)).toBe(false);
    expect(await isFromDiscord(req('00'.repeat(64)), '{"type":1}', WED, key)).toBe(false);
    expect(await isFromDiscord(req(''), '{"type":1}', WED, key)).toBe(false);
    expect(await isFromDiscord(req(sig), '{"type":1}', new Date(WED.getTime() + 600_000), key)).toBe(false);
  });
});

describe('/knight', () => {
  const user = (id: string) => ({ id, username: 'ada', global_name: 'Ada' });
  const ask = async (data: object, from = '900', d = discord()) => {
    const work: Promise<unknown>[] = [];
    const res = await answer(db, { type: 2, token: 'tok', member: { user: user(from) }, data: { name: 'knight', ...data } }, WED, (p) => work.push(p), d.f, [0, 0, 0]);
    await Promise.all(work);
    return { reply: (await res.json()) as { type: number; data?: { content: string; flags: number } }, d };
  };

  it('answers the check Discord sends', async () => {
    expect(await (await answer(db, { type: 1, token: '' }, WED, () => undefined)).json()).toEqual({ type: 1 });
  });

  it('draws your knight with its shown gear, rank and streak', async () => {
    makeKnight(ADA);
    sql("UPDATE profiles SET current_streak_days = 9, last_drill_local_date = '2027-01-05' WHERE id = ?", ADA);
    for (const item of ['mail-coif', 'hauberk']) sql("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, ?, 1, 1, 'map', ?)", ADA, item, WED.toISOString());
    const { reply, d } = await ask({});
    expect(reply.type).toBe(5);
    expect(d.sent[0].method).toBe('PATCH');
    expect(d.sent[0].url).toContain('/tok/messages/@original');
    expect([...d.sent[0].png!.slice(0, 4)]).toEqual(PNG);
    const embed = d.sent[0].message.embeds[0];
    expect(embed.title).toBe("Ada's knight");
    expect(embed.description).toBe('**Knight**');
    expect(embed.fields).toEqual([
      { name: 'Streak', value: '9 days', inline: true },
      { name: 'Positions trained', value: '360', inline: true },
      { name: 'Next: Vanguard', value: '290 positions and 8 days to go', inline: false },
      { name: 'Wearing', value: 'Mail Coif, Hauberk', inline: false },
    ]);
    expect(JSON.stringify(d.sent)).not.toMatch(/Real Name|@x\.io|11111111/);
  });

  it('tries again when Discord has not stored the placeholder yet', async () => {
    const d = discord(404, 10015);
    const late = (async (...a: Parameters<typeof fetch>) => {
      if (d.sent.length === 2) d.state.status = 200;
      return d.f(...a);
    }) as typeof fetch;
    await ask({}, '900', { ...d, f: late });
    expect(d.sent).toHaveLength(3);
    expect(d.sent[2].message.embeds[0].title).toBe("Ada's knight");
  });

  it('does not repeat a rejected card, and says it failed', async () => {
    const d = discord(400);
    await ask({}, '900', d);
    expect(d.sent).toHaveLength(2);
    expect(d.sent[1].message.content).toContain("Couldn't draw");
  });

  it('an ended streak shows as 0', async () => {
    sql("UPDATE profiles SET current_streak_days = 9, last_drill_local_date = '2026-12-20' WHERE id = ?", ADA);
    const { d } = await ask({});
    expect(d.sent[0].message.embeds[0].fields[0].value).toBe('0 days');
  });

  it("shows someone else's, or says privately that they aren't connected", async () => {
    const other = (id: string) => ({ options: [{ name: 'player', value: id }], resolved: { users: { [id]: { ...user(id), global_name: 'Zed' } } } });
    expect((await ask(other('900'), '777')).d.sent[0].message.embeds[0].title).toBe("Zed's knight");
    const none = (await ask(other('555'))).reply;
    expect(none).toMatchObject({ type: 4, data: { flags: 64 } });
    expect(none.data!.content).toContain("hasn't connected");
    expect((await ask({}, '777')).reply.data!.content).toContain('profile#discord');
  });
});

describe('rank-ups', () => {
  it('records the first rank quietly, then posts a new one once', async () => {
    const d = discord();
    expect(await announceRanks(db, HOOK, WED, d.f)).toBe(0);
    expect(rankOf(ADA)).toBe(1);
    makeKnight(ADA);
    expect(await announceRanks(db, HOOK, WED, d.f)).toBe(1);
    expect(d.sent[0].message.content).toBe('<@900> reached **Knight**!');
    expect(d.sent[0].message.allowed_mentions).toEqual({ users: ['900'] });
    expect(await announceRanks(db, HOOK, WED, d.f)).toBe(0);
    expect(d.sent).toHaveLength(1);
  });

  it('an existing Knight is not announced on the first check', async () => {
    makeKnight(ADA);
    expect(await announceRanks(db, HOOK, WED, discord().f)).toBe(0);
    expect(rankOf(ADA)).toBe(5);
  });

  it('skips ranks below Knight and players who switched it off', async () => {
    const d = discord();
    await announceRanks(db, HOOK, WED, d.f);
    for (let day = 1; day <= 4; day++) train(ADA, `2026-12-0${day}T12:00:00.000Z`, 20);
    await announceRanks(db, HOOK, WED, d.f);
    expect(rankOf(ADA)).toBe(3);
    sql('UPDATE discord_links SET announce = 0');
    makeKnight(ADA);
    await announceRanks(db, HOOK, WED, d.f);
    expect(rankOf(ADA)).toBe(5);
    expect(d.sent).toHaveLength(0);
  });

  it('tries again after a refusal, but not when Discord may have posted it', async () => {
    const d = discord(429);
    sql('UPDATE discord_links SET rank = 4');
    makeKnight(ADA);
    await expect(announceRanks(db, HOOK, WED, d.f)).rejects.toThrow('429');
    expect(rankOf(ADA)).toBe(4);
    d.state.status = 502;
    await expect(announceRanks(db, HOOK, WED, d.f)).rejects.toThrow(/^(?!.*secret)/);
    expect(rankOf(ADA)).toBe(5);
  });
});

describe('leaderboards', () => {
  beforeEach(() => {
    train(ADA, '2027-01-05T12:00:00.000Z', 12);
    train(BOB, '2027-01-05T12:00:00.000Z', 40);
    train(CAT, '2027-01-05T12:00:00.000Z', 99); // no chess name and not on Discord
    train(ADA, '2027-01-03T23:59:00.000Z', 500); // the week before
  });

  it('weeks start on Monday, UTC', () => {
    expect(weekStart(new Date('2027-01-10T23:59:00.000Z')).toISOString()).toBe('2027-01-04T00:00:00.000Z');
    expect(weekStart(MON).toISOString()).toBe('2027-01-11T00:00:00.000Z');
  });

  it('posts and pins one board, then edits it, and replaces a deleted one', async () => {
    const d = discord();
    await updateLiveBoard(db, HOOK, 'bot', WED, d.f);
    expect(d.sent.map((s) => s.method)).toEqual(['POST', 'PUT']);
    expect(d.sent[1].url).toContain('/channels/c1/pins/m1');
    expect(d.sent[0].message.embeds[0].fields[0]).toEqual({ name: 'Most solved', value: '1. bob\\_b: 40 positions\n2. <@900>: 12 positions' });
    expect(d.sent[0].message.allowed_mentions).toEqual({ parse: [] });
    await updateLiveBoard(db, HOOK, 'bot', WED, d.f);
    expect(d.sent[2]).toMatchObject({ method: 'PATCH', url: `${HOOK}/messages/m1` });
    Object.assign(d.state, { status: 404, code: 10008 });
    await expect(updateLiveBoard(db, HOOK, 'bot', WED, d.f)).rejects.toThrow();
    expect(d.sent.slice(3).map((s) => s.method)).toEqual(['PATCH', 'POST']);
  });

  it('leaves out players who hid themselves', async () => {
    sql('UPDATE profiles SET leaderboard_opt_out = 1 WHERE id = ?', BOB);
    const d = discord();
    await updateLiveBoard(db, HOOK, 'bot', WED, d.f);
    expect(JSON.stringify(d.sent)).not.toContain('bob');
  });

  it("posts last week's winners once, on Monday", async () => {
    const d = discord();
    expect(await postWinners(db, HOOK, WED, d.f)).toBe(false);
    d.state.status = 400;
    await expect(postWinners(db, HOOK, MON, d.f)).rejects.toThrow('400');
    d.state.status = 200;
    expect(await postWinners(db, HOOK, MON, d.f)).toBe(true);
    expect(await postWinners(db, HOOK, MON, d.f)).toBe(false);
    expect(d.sent).toHaveLength(2);
    expect(d.sent[1].message.embeds[0].description).toContain('bob\\_b takes the week');
    expect([...d.sent[1].png!.slice(0, 4)]).toEqual(PNG);
  });
});
