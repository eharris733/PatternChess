import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { RpcError } from './core';
import { registry } from './index';
import { handlers as trainingHandlers } from './training';
import { handlers, MAX_LINK_IDS, MAX_MARK_SCANNED, type GameLinkRow, type UnscannedGameRow } from './vault';
import { openTestD1, type TestD1 } from './testD1';

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
const bob: SessionUser = { id: 'u-bob', email: 'bob@example.com', name: 'Bob', image: null, provider: 'google' };

let db: TestD1;

function call<T = unknown>(name: string, user: SessionUser, args: Record<string, unknown> = {}): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user, request: new Request('https://x'), waitUntil: () => {} };
  return (handlers[name] ?? trainingHandlers[name]).handler(ctx, args) as Promise<T>;
}

function addUser(id: string, email: string) {
  const now = new Date().toISOString();
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, email, now, now);
}

function addGame(id: string, userId: string, platform: string, externalId: string, timeControl: string | null) {
  db.sqlite
    .prepare(
      `INSERT INTO games (id, user_id, platform, username, opponent, pgn, external_game_id, time_control)
       VALUES (?, ?, ?, 'me', 'them', '1. e4 *', ?, ?)`,
    )
    .run(id, userId, platform, externalId, timeControl);
}

beforeEach(async () => {
  db = await openTestD1();
  addUser('u-alice', 'alice@example.com');
  addUser('u-bob', 'bob@example.com');
  addGame('g-li', 'u-alice', 'lichess', 'AbCd1234', '600+5');
  addGame('g-cc', 'u-alice', 'chess.com', '123456789', '1/86400');
  addGame('g-bob', 'u-bob', 'lichess', 'ZzZz9999', '180+0');
});
afterEach(() => db.close());

describe('vault.gameLinks', () => {
  it('is registered as a signed-in user RPC', () => {
    expect(registry['vault.gameLinks']?.auth).toBe('user');
  });

  it("returns the site game ids of the caller's games only", async () => {
    const rows = await call<GameLinkRow[]>('vault.gameLinks', alice, { ids: ['g-li', 'g-cc', 'g-bob', 'nope'] });
    expect(rows.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 'g-cc', platform: 'chess.com', external_game_id: '123456789', time_control: '1/86400' },
      { id: 'g-li', platform: 'lichess', external_game_id: 'AbCd1234', time_control: '600+5' },
    ]);
    const bobs = await call<GameLinkRow[]>('vault.gameLinks', bob, { ids: ['g-li', 'g-bob'] });
    expect(bobs.map((r) => r.id)).toEqual(['g-bob']);
  });

  it('chunks long id lists under the D1 parameter cap and dedupes', async () => {
    const ids = [...Array.from({ length: 250 }, (_, i) => `missing-${i}`), 'g-li', 'g-li'];
    const rows = await call<GameLinkRow[]>('vault.gameLinks', alice, { ids });
    expect(rows.map((r) => r.id)).toEqual(['g-li']);
  });

  it('answers an empty list without a query and rejects bad args', async () => {
    expect(await call('vault.gameLinks', alice, { ids: [] })).toEqual([]);
    await expect(call('vault.gameLinks', alice, {})).rejects.toBeInstanceOf(RpcError);
    await expect(call('vault.gameLinks', alice, { ids: [1, 2] })).rejects.toBeInstanceOf(RpcError);
    const tooMany = Array.from({ length: MAX_LINK_IDS + 1 }, (_, i) => `x${i}`);
    await expect(call('vault.gameLinks', alice, { ids: tooMany })).rejects.toBeInstanceOf(RpcError);
  });
});

describe('brilliancies', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    game_id: 'g-li',
    ply: 20,
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3',
    played_uci: 'c4f7',
    played_san: 'Bxf7+',
    best_uci: 'c4f7',
    eval_before: 30,
    eval_after: -40,
    sacrifice_pawns: 2,
    class: 'brilliant',
    source: 'analysis',
    ...over,
  });

  it('are user-scoped and registered', () => {
    for (const n of ['brilliancies.list', 'brilliancies.upsertMany', 'brilliancies.delete', 'brilliancies.clearGame']) {
      expect(registry[n]?.auth).toBe('user');
    }
  });

  it('saves only rows for the caller\'s own games and lists them', async () => {
    const res = await call<{ saved: number }>('brilliancies.upsertMany', alice, {
      rows: [row(), row({ game_id: 'g-bob' }), row({ game_id: 'nope' })],
    });
    expect(res.saved).toBe(1);
    const mine = await call<Array<{ game_id: string; class: string }>>('brilliancies.list', alice);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ game_id: 'g-li', class: 'brilliant', sacrifice_pawns: 2 });
    expect(await call('brilliancies.list', bob)).toEqual([]);
  });

  it('drops stored brilliants played at +3 or better (found before that rule); a great move there stays', async () => {
    await call('brilliancies.upsertMany', alice, {
      rows: [row(), row({ ply: 30, eval_before: 300 }), row({ ply: 40, eval_before: 450, class: 'great', source: 'review' })],
    });
    const mine = await call<Array<{ ply: number }>>('brilliancies.list', alice);
    expect(mine.map((r) => r.ply).sort()).toEqual([20, 40]);
  });

  it('a review row replaces an analysis row; an analysis row never overwrites a review row', async () => {
    await call('brilliancies.upsertMany', alice, { rows: [row()] });
    await call('brilliancies.upsertMany', alice, { rows: [row({ class: 'great', source: 'review' })] });
    await call('brilliancies.upsertMany', alice, { rows: [row({ class: 'brilliant', source: 'analysis' })] });
    const mine = await call<Array<{ class: string; source: string }>>('brilliancies.list', alice);
    expect(mine).toEqual([expect.objectContaining({ class: 'great', source: 'review' })]);
  });

  it('rejects bad classes, sources and moves', async () => {
    await expect(call('brilliancies.upsertMany', alice, { rows: [row({ class: 'blunder' })] })).rejects.toBeInstanceOf(RpcError);
    await expect(call('brilliancies.upsertMany', alice, { rows: [row({ source: 'x' })] })).rejects.toBeInstanceOf(RpcError);
    await expect(call('brilliancies.upsertMany', alice, { rows: [row({ played_uci: 'Bxf7' })] })).rejects.toBeInstanceOf(RpcError);
  });

  it('deletes only the caller\'s rows, and cascades with the game', async () => {
    await call('brilliancies.upsertMany', alice, { rows: [row(), row({ ply: 30 })] });
    const [first] = await call<Array<{ id: string }>>('brilliancies.list', alice);
    await call('brilliancies.delete', bob, { id: first.id });
    expect(await call<unknown[]>('brilliancies.list', alice)).toHaveLength(2);
    await call('brilliancies.delete', alice, { id: first.id });
    expect(await call<unknown[]>('brilliancies.list', alice)).toHaveLength(1);
    db.sqlite.prepare("DELETE FROM games WHERE id = 'g-li'").run();
    expect(await call<unknown[]>('brilliancies.list', alice)).toHaveLength(0);
  });
});

describe('brilliant-move backfill', () => {
  const analyzed = (id: string, at: string, playedAt: string) =>
    db.sqlite.prepare('UPDATE games SET analyzed_at = ?, played_at = ?, user_color = ? WHERE id = ?').run(at, playedAt, 'white', id);

  it('are user-scoped and registered', () => {
    for (const n of ['brilliancies.unscannedGames', 'brilliancies.unscannedCount', 'brilliancies.markScanned']) {
      expect(registry[n]?.auth).toBe('user');
    }
  });

  it("lists the caller's analyzed, unscanned games newest first and counts them", async () => {
    analyzed('g-li', '2026-11-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z');
    analyzed('g-cc', '2026-11-01T00:00:00.000Z', '2026-10-05T00:00:00.000Z');
    analyzed('g-bob', '2026-11-01T00:00:00.000Z', '2026-10-05T00:00:00.000Z');
    const rows = await call<UnscannedGameRow[]>('brilliancies.unscannedGames', alice, { limit: 10 });
    expect(rows.map((r) => r.id)).toEqual(['g-cc', 'g-li']);
    expect(rows[0]).toEqual({ id: 'g-cc', pgn: '1. e4 *', username: 'me', user_color: 'white' });
    expect(await call('brilliancies.unscannedCount', alice)).toEqual({ count: 2 });
    expect((await call<UnscannedGameRow[]>('brilliancies.unscannedGames', alice, { limit: 1 })).map((r) => r.id)).toEqual(['g-cc']);
  });

  it('skips unanalyzed games, and markScanned stamps only the caller\'s games', async () => {
    analyzed('g-li', '2026-11-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z');
    analyzed('g-bob', '2026-11-01T00:00:00.000Z', '2026-10-05T00:00:00.000Z');
    expect((await call<UnscannedGameRow[]>('brilliancies.unscannedGames', alice)).map((r) => r.id)).toEqual(['g-li']);
    await call('brilliancies.markScanned', alice, { gameIds: ['g-li', 'g-bob'] });
    expect(await call('brilliancies.unscannedGames', alice)).toEqual([]);
    expect(await call('brilliancies.unscannedCount', alice)).toEqual({ count: 0 });
    expect(await call('brilliancies.unscannedCount', bob)).toEqual({ count: 1 });
    const tooMany = Array.from({ length: MAX_MARK_SCANNED + 1 }, (_, i) => `x${i}`);
    await expect(call('brilliancies.markScanned', alice, { gameIds: tooMany })).rejects.toBeInstanceOf(RpcError);
  });

  it('games.markAnalyzed stamps the scan too (sync analysis scans as it goes)', async () => {
    await call('games.markAnalyzed', alice, { gameId: 'g-li' });
    const row = db.sqlite.prepare('SELECT analyzed_at, brilliancy_scanned_at FROM games WHERE id = ?').get('g-li') as {
      analyzed_at: string;
      brilliancy_scanned_at: string;
    };
    expect(row.brilliancy_scanned_at).toBe(row.analyzed_at);
    expect(await call('brilliancies.unscannedCount', alice)).toEqual({ count: 0 });
  });
});
