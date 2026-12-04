import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultProfileRow } from './auth';
import { claimParkedGuest, isSignupEmail, parkGuest, PARKED_GUEST_TTL_S } from './authEmail';
import { type AppEnv, insertStmt } from './db';
import { openTestD1, type TestD1 } from './rpc/testD1';

let db: TestD1;
const now = () => new Date().toISOString();

function kv() {
  const map = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    map,
    ttls,
    get: async (k: string) => map.get(k) ?? null,
    put: async (k: string, v: string, o?: { expirationTtl?: number }) => {
      map.set(k, v);
      ttls.set(k, o?.expirationTtl);
    },
    delete: async (k: string) => {
      map.delete(k);
    },
  } as unknown as KVNamespace & { map: Map<string, string>; ttls: Map<string, number | undefined> };
}

function addUser(id: string, email: string, guest = false) {
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, isAnonymous) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, id, email, guest ? 0 : 1, now(), now(), guest ? 1 : 0);
}

async function addGame(id: string, userId: string) {
  await insertStmt(db, 'games', {
    id, user_id: userId, platform: 'lichess', username: 'magnus', opponent: 'x', pgn: '1. e4 *', external_game_id: id, created_at: now(),
  }).run();
}

const gamesOf = (userId: string) =>
  Number((db.sqlite.prepare('SELECT count(*) AS n FROM games WHERE user_id = ?').get(userId) as { n: number }).n);

describe('email sign-up addresses', () => {
  it('takes real addresses, never our placeholders', () => {
    expect(isSignupEmail('ada@example.com')).toBe(true);
    expect(isSignupEmail(' ada@example.com ')).toBe(true);
    expect(isSignupEmail('x@lichess.invalid')).toBe(false);
    expect(isSignupEmail('temp-1@guest.invalid')).toBe(false);
    expect(isSignupEmail('not an email')).toBe(false);
    expect(isSignupEmail(undefined)).toBe(false);
  });
});

describe('a guest parked under an email address', () => {
  let store: ReturnType<typeof kv>;
  let env: AppEnv;

  beforeEach(async () => {
    db = await openTestD1();
    store = kv();
    env = { DB: db, AUTH_KV: store } as unknown as AppEnv;
    addUser('guest', 'temp-guest@guest.invalid', true);
    await insertStmt(db, 'profiles', { ...defaultProfileRow({ id: 'guest', email: 'temp-guest@guest.invalid' }), lichess_username: 'magnus' }).run();
    await addGame('g1', 'guest');
    await addGame('g2', 'guest');
    addUser('ada', 'ada@example.com');
    await insertStmt(db, 'profiles', defaultProfileRow({ id: 'ada', email: 'ada@example.com' })).run();
  });
  afterEach(() => db.close());

  it("joins the account the address signs in to, from any browser, once", async () => {
    await parkGuest(store, 'Ada@Example.com', 'guest');
    expect(store.ttls.get('guest-pending:ada@example.com')).toBe(PARKED_GUEST_TTL_S);
    expect(await claimParkedGuest(env, 'ada', null)).toBe('guest');
    expect(gamesOf('ada')).toBe(2);
    expect(store.map.size).toBe(0);
    expect(await claimParkedGuest(env, 'ada', null)).toBeNull();
  });

  it('leaves the same-browser guest to the anonymous plugin', async () => {
    await parkGuest(store, 'ada@example.com', 'guest');
    expect(await claimParkedGuest(env, 'ada', 'guest')).toBeNull();
    expect(gamesOf('ada')).toBe(0);
    expect(store.map.size).toBe(0);
  });

  it('never merges a real account, or into a guest', async () => {
    addUser('bob', 'bob@example.com');
    await parkGuest(store, 'ada@example.com', 'bob');
    expect(await claimParkedGuest(env, 'ada', null)).toBeNull();
    await parkGuest(store, 'temp-guest@guest.invalid', 'guest');
    expect(await claimParkedGuest(env, 'guest', null)).toBeNull();
    expect(gamesOf('guest')).toBe(2);
  });

  it('does nothing for an address with no parked guest', async () => {
    expect(await claimParkedGuest(env, 'ada', null)).toBeNull();
  });
});
