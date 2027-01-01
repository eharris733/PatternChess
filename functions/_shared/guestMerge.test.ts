import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultProfileRow } from './auth';
import { insertStmt } from './db';
import { mergeGuestInto, NOT_MERGED_TABLES, USER_OWNED_TABLES } from './guestMerge';
import { openTestD1, type TestD1 } from './rpc/testD1';

let db: TestD1;
const now = () => new Date().toISOString();

function addUser(id: string, guest = false) {
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, isAnonymous) VALUES (?, ?, ?, 0, ?, ?, ?)')
    .run(id, id, guest ? `temp-${id}@guest.invalid` : `${id}@example.com`, now(), now(), guest ? 1 : 0);
}

async function addProfile(id: string, patch: Record<string, unknown> = {}) {
  await insertStmt(db, 'profiles', { ...defaultProfileRow({ id, email: `${id}@example.com` }), ...patch }).run();
}

async function addGame(id: string, userId: string, ext: string) {
  await insertStmt(db, 'games', {
    id, user_id: userId, platform: 'lichess', username: 'magnus', opponent: 'x', pgn: '1. e4 *',
    external_game_id: ext, created_at: now(),
  }).run();
}

async function addBlunder(id: string, userId: string, gameId: string, fen: string) {
  await insertStmt(db, 'blunders', {
    id, user_id: userId, game_id: gameId, fen, move_number: 10, played_move: 'e2e4', correct_moves: ['d2d4'],
    eval_before: 100, eval_after: -300, eval_swing: 40, side_to_move: 'white',
  }).run();
}

const count = (table: string, col: string, id: string) =>
  Number((db.sqlite.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${col} = ?`).get(id) as { n: number }).n);

describe('mergeGuestInto', () => {
  beforeEach(async () => {
    db = await openTestD1();
    addUser('guest', true);
    await addProfile('guest', { lichess_username: 'magnus', current_streak_days: 1, last_drill_local_date: '2026-12-03', anon_id: 'anon-1' });
    await addGame('g1', 'guest', 'ext-1');
    await addGame('g2', 'guest', 'ext-2');
    await addBlunder('b1', 'guest', 'g1', 'fen-1');
    await addBlunder('b2', 'guest', 'g2', 'fen-2');
    await insertStmt(db, 'training_sessions', { id: 's1', user_id: 'guest', local_date: '2026-12-03', blunders_attempted: 5 }).run();
  });
  afterEach(() => db.close());

  it('moves everything onto a brand-new account and copies the guest profile', async () => {
    addUser('new');
    await addProfile('new');
    const res = await mergeGuestInto(db, 'guest', 'new');
    expect(res.returning).toBe(false);
    expect(res.moved).toMatchObject({ games: 2, blunders: 2, training_sessions: 1 });
    expect(count('games', 'user_id', 'new')).toBe(2);
    expect(count('blunders', 'user_id', 'new')).toBe(2);
    expect(count('training_sessions', 'user_id', 'new')).toBe(1);
    const p = db.sqlite.prepare('SELECT lichess_username, current_streak_days, last_drill_local_date, anon_id FROM profiles WHERE id = ?').get('new');
    expect(p).toEqual({ lichess_username: 'magnus', current_streak_days: 1, last_drill_local_date: '2026-12-03', anon_id: 'anon-1' });
    expect(count('games', 'user_id', 'guest')).toBe(0);
  });

  it('keeps a returning account its own copy of duplicate games and positions', async () => {
    addUser('old');
    await addProfile('old', { lichess_username: 'MagnusOld', current_streak_days: 9 });
    await addGame('old-g1', 'old', 'ext-1'); // same game as the guest's g1
    await addBlunder('old-b1', 'old', 'old-g1', 'fen-1');
    const res = await mergeGuestInto(db, 'guest', 'old');
    expect(res.returning).toBe(true);
    // g2 + its blunder are new; g1 and b1 were duplicates and are gone.
    expect(count('games', 'user_id', 'old')).toBe(2);
    expect(count('blunders', 'user_id', 'old')).toBe(2);
    expect(count('games', 'id', 'g1')).toBe(0);
    expect(count('blunders', 'id', 'b1')).toBe(0);
    expect(count('blunders', 'user_id', 'guest')).toBe(0);
    const p = db.sqlite.prepare('SELECT lichess_username, current_streak_days FROM profiles WHERE id = ?').get('old');
    expect(p).toEqual({ lichess_username: 'MagnusOld', current_streak_days: 9 });
  });

  it('leaves no ownerless rows once better-auth deletes the guest', async () => {
    addUser('new');
    await addProfile('new');
    await mergeGuestInto(db, 'guest', 'new');
    db.sqlite.prepare('DELETE FROM user WHERE id = ?').run('guest');
    expect(Number((db.sqlite.prepare('SELECT count(*) AS n FROM blunders WHERE user_id IS NULL').get() as { n: number }).n)).toBe(0);
    expect(Number((db.sqlite.prepare('SELECT count(*) AS n FROM games WHERE user_id IS NULL').get() as { n: number }).n)).toBe(0);
    expect(count('blunders', 'user_id', 'new')).toBe(2);
  });

  it("carries the guest's knight to a new account, and to a returning one only without its own", async () => {
    const face = JSON.stringify({ skin: 'tan', hair: 'short', hairColor: 'black', eyes: 'round' });
    db.sqlite.prepare('UPDATE profiles SET avatar = ? WHERE id = ?').run(face, 'guest');
    addUser('new');
    await addProfile('new');
    addUser('old');
    const ownParts = { skin: 'pale', hair: 'long', hairColor: 'red', eyes: 'narrow' };
    const own = JSON.stringify(ownParts);
    await addProfile('old', { avatar: ownParts });
    await addGame('old-g', 'old', 'ext-old');
    await mergeGuestInto(db, 'guest', 'new');
    expect(db.sqlite.prepare('SELECT avatar FROM profiles WHERE id = ?').get('new')).toEqual({ avatar: face });

    addUser('guest2', true);
    await addProfile('guest2', { avatar: JSON.parse(face) });
    await mergeGuestInto(db, 'guest2', 'old');
    expect(db.sqlite.prepare('SELECT avatar FROM profiles WHERE id = ?').get('old')).toEqual({ avatar: own });
  });

  it('is a no-op for the same id or a second run', async () => {
    addUser('new');
    await addProfile('new');
    expect((await mergeGuestInto(db, 'guest', 'guest')).moved).toEqual({});
    await mergeGuestInto(db, 'guest', 'new');
    expect((await mergeGuestInto(db, 'guest', 'new')).moved).toEqual({});
  });

  it('covers every table that has a user_id column', () => {
    const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const withUserId = tables
      .map((t) => t.name)
      .filter((name) =>
        (db.sqlite.prepare(`PRAGMA table_info(${JSON.stringify(name)})`).all() as { name: string }[]).some((c) => c.name === 'user_id'),
      );
    const listed = new Set<string>([...USER_OWNED_TABLES, ...NOT_MERGED_TABLES]);
    expect(withUserId.filter((t) => !listed.has(t))).toEqual([]);
  });
});
