import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { BOTS } from '../../../src/bots/roster';
import { RpcError } from './core';
import { handlers } from './bots';
import { openTestD1, type TestD1 } from './testD1';

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
const bob: SessionUser = { id: 'u-bob', email: 'bob@example.com', name: 'Bob', image: null, provider: 'google' };

// White mates in four (Scholar's mate) / Black mates in two (Fool's mate).
const SCHOLARS = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#';
const FOOLS = '1. f3 e5 2. g4 Qh4#';

let db: TestD1;

function call<T = unknown>(name: string, user: SessionUser, args: Record<string, unknown> = {}): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user, request: new Request('https://x'), waitUntil: () => {} };
  return handlers[name].handler(ctx, args) as Promise<T>;
}

async function rejects(p: Promise<unknown>, status: number) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(RpcError);
  expect((err as RpcError).status).toBe(status);
}

function addUser(id: string) {
  const now = new Date().toISOString();
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, `${id}@example.com`, now, now);
}

const win = (botId: string, user = alice) =>
  call<{ gameId: string; firstWin: boolean; unlocked: string | null }>('bots.recordGame', user, {
    botId,
    userColor: 'white',
    result: 'win',
    moves: SCHOLARS,
  });

beforeEach(async () => {
  db = await openTestD1();
  addUser('u-alice');
  addUser('u-bob');
});

afterEach(() => db.close());

describe('bots.recordGame', () => {
  it('stores a win as a game, a bot game and progress, and unlocks the next villain', async () => {
    const r = await win(BOTS[0].id);
    expect(r).toMatchObject({ firstWin: true, unlocked: BOTS[1].id });
    const game = db.sqlite.prepare('SELECT platform, external_game_id, opponent, result, user_color, pgn FROM games WHERE id = ?').get(r.gameId) as Record<string, string>;
    expect(game).toMatchObject({ platform: 'pgn', external_game_id: `bot:${r.gameId}`, opponent: BOTS[0].name, result: '1-0', user_color: 'white' });
    expect(game.pgn).toContain(`[Black "${BOTS[0].name}"]`);
    expect(game.pgn).toContain('Qxf7#');
    const progress = await call<{ beaten: string[] }>('bots.progress', alice);
    expect(progress.beaten).toEqual([BOTS[0].id]);
    // Bob's ladder is his own.
    expect((await call<{ beaten: string[] }>('bots.progress', bob)).beaten).toEqual([]);
  });

  it('a second win is not a first win', async () => {
    await win(BOTS[0].id);
    expect((await win(BOTS[0].id)).firstWin).toBe(false);
  });

  it('keeps villains past the first two locked until the one before is beaten', async () => {
    await rejects(win(BOTS[2].id), 403);
    await win(BOTS[1].id);
    expect((await win(BOTS[2].id)).firstWin).toBe(true);
  });

  it('supporters can face any villain', async () => {
    db.sqlite.prepare('INSERT INTO supporters (user_id, stripe_customer_id, status) VALUES (?, ?, ?)').run('u-alice', 'cus_a', 'active');
    expect((await win(BOTS[BOTS.length - 1].id)).firstWin).toBe(true);
  });

  it('a win needs the villain mated on the board', async () => {
    await rejects(call('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'white', result: 'win', moves: '1. e4 e5' }), 400);
    // Fool's mate mates White: as White that is a loss, never a win.
    await rejects(call('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'white', result: 'win', moves: FOOLS }), 400);
    const loss = await call<{ firstWin: boolean }>('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'white', result: 'loss', moves: FOOLS });
    expect(loss.firstWin).toBe(false);
  });

  it('an unfinished game can be a resignation or an agreed draw', async () => {
    await call('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'black', result: 'loss', moves: '1. e4 e5 2. Nf3' });
    await call('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'black', result: 'draw', moves: '1. e4 e5 2. Nf3' });
    const row = db.sqlite.prepare('SELECT wins, losses, draws, beaten_at FROM bot_progress WHERE user_id = ?').get('u-alice');
    expect(row).toEqual({ wins: 0, losses: 1, draws: 1, beaten_at: null });
  });

  it('rejects illegal games and unknown bots', async () => {
    await rejects(call('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'white', result: 'loss', moves: '1. e5' }), 400);
    await rejects(call('bots.recordGame', alice, { botId: 'nobody', userColor: 'white', result: 'loss', moves: '1. e4' }), 400);
  });
});
