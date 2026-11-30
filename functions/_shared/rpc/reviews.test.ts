import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { RpcError } from './core';
import { handlers } from './reviews';
import { openTestD1, type TestD1 } from './testD1';

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
const bob: SessionUser = { id: 'u-bob', email: 'bob@example.com', name: 'Bob', image: null, provider: 'google' };

let db: TestD1;

function call<T = unknown>(name: string, user: SessionUser, args: Record<string, unknown> = {}): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user, request: new Request('https://x'), waitUntil: () => {} };
  return handlers[name].handler(ctx, args) as Promise<T>;
}

function addUser(id: string) {
  const now = new Date().toISOString();
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, `${id}@example.com`, now, now);
}

function addGame(id: string, userId: string, hoursAgo: number) {
  const played = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  db.sqlite
    .prepare(
      `INSERT INTO games (id, user_id, platform, username, opponent, pgn, external_game_id, played_at, created_at)
       VALUES (?, ?, 'lichess', 'me', 'them', '1. e4 *', ?, ?, ?)`,
    )
    .run(id, userId, `ext-${id}`, played, played);
}

beforeEach(async () => {
  db = await openTestD1();
  addUser('u-alice');
  addUser('u-bob');
  addGame('old', 'u-alice', 72);
  addGame('mid', 'u-alice', 20);
  addGame('new', 'u-alice', 2);
  addGame('bobs', 'u-bob', 1);
});

afterEach(() => db.close());

describe('reviews', () => {
  it('the candidate is the newest unreviewed game from the last 48 hours', async () => {
    expect(await call<{ game_id: string }>('reviews.candidate', alice)).toMatchObject({ game_id: 'new' });
    await call('reviews.save', alice, { gameId: 'new', score: 7, maxScore: 10, answers: [{ ply: 4, answer: 'good' }] });
    expect(await call<{ game_id: string }>('reviews.candidate', alice)).toMatchObject({ game_id: 'mid' });
    await call('reviews.save', alice, { gameId: 'mid', score: 10, maxScore: 10, answers: [] });
    expect(await call('reviews.candidate', alice)).toBeNull(); // 'old' is outside the window
  });

  it('saving again replaces the review, and reads it back', async () => {
    await call('reviews.save', alice, { gameId: 'new', score: 3, maxScore: 10, answers: [] });
    await call('reviews.save', alice, { gameId: 'new', score: 9, maxScore: 10, answers: [{ ply: 2, answer: 'blunder' }] });
    const r = await call<{ score: number; answers: unknown[] }>('reviews.get', alice, { gameId: 'new' });
    expect(r.score).toBe(9);
    expect(r.answers).toEqual([{ ply: 2, answer: 'blunder' }]);
  });

  it("can't review someone else's game, and rejects bad scores", async () => {
    await expect(call('reviews.save', alice, { gameId: 'bobs', score: 1, maxScore: 10, answers: [] })).rejects.toBeInstanceOf(RpcError);
    await expect(call('reviews.save', alice, { gameId: 'new', score: 11, maxScore: 10, answers: [] })).rejects.toBeInstanceOf(RpcError);
    expect(await call('reviews.get', bob, { gameId: 'new' })).toBeNull();
  });
});
