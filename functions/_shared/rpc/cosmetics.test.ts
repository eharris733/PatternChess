import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { handlers as cosmetics } from './cosmetics';
import { handlers as profile } from './profile';
import { handlers as leaderboard } from './leaderboard';
import { KNIGHT_PARTS, NEW_FACE_OPTIONS, sanitizeFace, websiteAvatar } from '../knightFaces';
import { openTestD1, type TestD1 } from './testD1';
import { AVATAR_OPTIONS, defaultAvatar, sanitizeAvatar, type AvatarPart } from '../../../src/lib/avatar';
import { PIECE_SET_PRICES, THEME_PRICES } from '../../../src/lib/cosmeticShop';

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
let db: TestD1;
const ALL = { ...cosmetics, ...profile, ...leaderboard };

function call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user: alice, request: new Request('https://x'), waitUntil: () => {} };
  return ALL[name].handler(ctx, args) as Promise<T>;
}
const sql = (q: string, ...p: (string | number | null)[]) => db.sqlite.prepare(q).all(...p) as Record<string, unknown>[];
const balance = () => Number(sql('SELECT coalesce(sum(amount), 0) s FROM gold_ledger WHERE user_id = ?', alice.id)[0].s);
let g = 0;
const give = (amount: number) =>
  db.sqlite
    .prepare("INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES (?, ?, ?, ?, 'treasure', ?, ?)")
    .run(`g${++g}`, alice.id, amount, amount, `test${g}`, new Date().toISOString());

beforeEach(async () => {
  db = await openTestD1();
  const now = new Date().toISOString();
  db.sqlite
    .prepare('INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(alice.id, 'Alice', alice.email, now, now);
  await call('profile.getOrCreate');
});

describe('buying a look', () => {
  it('charges once and owns it', async () => {
    give(1000);
    const price = THEME_PRICES.walnut!;
    expect(await call('cosmetics.buy', { kind: 'theme', id: 'walnut' })).toEqual({ charged: price, balance: 1000 - price });
    expect(await call('cosmetics.buy', { kind: 'theme', id: 'walnut' })).toEqual({ charged: 0, balance: 1000 - price });
    expect(await call('cosmetics.owned')).toEqual({ owned: ['theme:walnut'] });
  });

  it('two taps at once charge once', async () => {
    give(5000);
    await Promise.all([1, 2, 3].map(() => call('cosmetics.buy', { kind: 'pieceSet', id: 'chessnut' })));
    expect(balance()).toBe(5000 - PIECE_SET_PRICES.chessnut!);
  });

  it('refuses one the balance does not cover, and takes nothing', async () => {
    give(THEME_PRICES.walnut! - 1);
    await expect(call('cosmetics.buy', { kind: 'theme', id: 'walnut' })).rejects.toMatchObject({ code: 'short' });
    expect(balance()).toBe(THEME_PRICES.walnut! - 1);
    expect(await call('cosmetics.owned')).toEqual({ owned: [] });
  });

  it('sells only priced themes and piece sets', async () => {
    give(5000);
    for (const args of [
      { kind: 'theme', id: 'default' },
      { kind: 'pieceSet', id: 'chaos' },
      { kind: 'flair', id: 'regular' },
      { kind: 'theme', id: 'toString' },
    ])
      await expect(call('cosmetics.buy', args)).rejects.toMatchObject({ status: 400 });
    expect(balance()).toBe(5000);
  });

  it("leaves the website's free unlocks alone: a theme nobody bought can still be worn, and nobody is grandfathered", async () => {
    expect(await call('profile.update', { patch: { theme: 'walnut' } })).toMatchObject({ theme: 'walnut' });
    await call('cosmetics.owned');
    expect(sql('SELECT cosmetics_grandfathered_at c FROM profiles WHERE id = ?', alice.id)[0].c).toBeNull();
  });
});

describe('new faces', () => {
  const base = defaultAvatar('u-alice');
  const face = { ...base, skin: 'orc', hair: 'braid', hairColor: 'teal', eyes: 'lashes', mouth: 'lips', facialHair: 'beard', cheeks: 'freckles' };
  const shown = { ...base, skin: 's3', hair: 'long', hairColor: 'blue', eyes: 'dots', mouth: 'smile' };

  it('keeps the whole face for the app and hands the website one it can draw', async () => {
    expect((await call('profile.update', { patch: { avatar: face }, faces: true })).avatar).toEqual(face);
    expect((await call('profile.get', { faces: true })).avatar).toEqual(face);
    expect((await call('profile.getOrCreate', { faces: true })).avatar).toEqual(face);
    expect((await call('profile.get')).avatar).toEqual(shown);
    expect((await call('profile.getOrCreate')).avatar).toEqual(shown);
    expect((await call('profile.update', { patch: { theme: 'slate' } })).avatar).toEqual(shown);
    expect((await call('profile.get', { faces: true })).avatar).toEqual(face);
  });

  it('every stand-in is a face the website accepts, and no new id is one it already has', () => {
    for (const [part, ids] of Object.entries(NEW_FACE_OPTIONS))
      for (const [id, standIn] of Object.entries(ids)) {
        expect(sanitizeAvatar({ ...base, [part]: standIn }), `${part}:${standIn}`).not.toBeNull();
        expect(AVATAR_OPTIONS[part as AvatarPart].some((o) => o.id === id), `${part}:${id}`).toBe(false);
        expect(websiteAvatar({ ...base, [part]: id })).toEqual({ ...base, [part]: standIn });
      }
  });

  it('plain avatars are untouched, none is left out, and nonsense is refused', () => {
    expect(sanitizeFace(base)).toEqual(base);
    expect(websiteAvatar(base)).toEqual(base);
    expect(sanitizeFace({ ...base, facialHair: 'none', cheeks: 'none' })).toEqual(base);
    for (const bad of [null, 'x', [], { ...base, skin: 'demon2' }, { ...base, hair: 'constructor' }, { ...base, facialHair: 'goat' }, { ...base, extra: 1 }])
      expect(sanitizeFace(bad)).toBeNull();
    expect(Object.keys(KNIGHT_PARTS)).toEqual(['facialHair', 'cheeks']);
  });
});
