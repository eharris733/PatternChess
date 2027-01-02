import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { BOTS } from '../../../src/bots/roster';
import { DUEL_ASSIST_PRICES } from '../../../src/lib/gold';
import { STORY_BOTS } from '../../../src/bots/pathways';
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
  call<{ gameId: string; firstWin: boolean; unlocked: string | null; gold: number; repeatPaid: boolean | null }>('bots.recordGame', user, {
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

  it('pays a first win 100 and a repeat win 10, at most 5 paid repeats a local day', async () => {
    const first = await win(BOTS[0].id);
    // 100 base: a player's first training of all has no streak yet.
    expect(first).toMatchObject({ firstWin: true, gold: 100, repeatPaid: null });
    // From then on today is a training day: repeats pay 10 +5%.
    const repeats = [];
    for (let i = 0; i < 7; i++) repeats.push(await win(BOTS[0].id));
    expect(repeats.map((r) => r.gold)).toEqual([11, 11, 11, 11, 11, 0, 0]);
    expect(repeats.map((r) => r.repeatPaid)).toEqual([true, true, true, true, true, false, false]);
    const rows = db.sqlite.prepare("SELECT ref FROM gold_ledger WHERE reason = 'bot_repeat'").all() as { ref: string }[];
    // One row per paid game, keyed by the local day and the recorded game id.
    expect(rows).toHaveLength(5);
    const day = new Date().toISOString().slice(0, 10);
    expect(rows.map((r) => r.ref).sort()).toEqual(repeats.slice(0, 5).map((r) => `${day}:${r.gameId}`).sort());
    // A loss pays nothing.
    const loss = await call<{ gold: number; repeatPaid: boolean | null }>('bots.recordGame', alice, { botId: BOTS[0].id, userColor: 'black', result: 'loss', moves: SCHOLARS });
    expect(loss).toMatchObject({ gold: 0, repeatPaid: null });
  });

  it("counts the repeat-win cap on the player's own local day", async () => {
    // A zone where it is already tomorrow (or still yesterday) than UTC keeps its own day key.
    db.sqlite
      .prepare("INSERT INTO profiles (id, referral_code, email_unsub_token, created_at, timezone) VALUES ('u-alice', 'rc-a', 'tok-a', ?, 'Pacific/Kiritimati')")
      .run(new Date().toISOString());
    await win(BOTS[0].id);
    await win(BOTS[0].id);
    const ref = (db.sqlite.prepare("SELECT ref FROM gold_ledger WHERE reason = 'bot_repeat'").get() as { ref: string }).ref;
    const kiritimati = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    expect(ref.startsWith(`${kiritimati}:`)).toBe(true);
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

const storyWin = (botId: string, botElo = 1500, user = alice) =>
  call<{ gameId: string; firstWin: boolean; unlocked: string | null; next: string | null }>('bots.recordGame', user, {
    botId,
    userColor: 'white',
    result: 'win',
    moves: SCHOLARS,
    botElo,
  });

const makeSupporter = (id = 'u-alice') =>
  db.sqlite.prepare('INSERT INTO supporters (user_id, stripe_customer_id, status) VALUES (?, ?, ?)').run(id, `cus_${id}`, 'active');

interface Progress {
  beaten: string[];
  story: { rating: { rating: number; platform: string } | null; selfRating: number | null; dealAcceptedAt: string | null; solved: number };
}

describe('the Lord of the Board story', () => {
  const ids = STORY_BOTS.map((b) => b.id);

  it('runs in order and stores the rating the challenger played at', async () => {
    await rejects(storyWin(ids[1]), 403);
    const r = await storyWin(ids[0], 1130);
    expect(r).toMatchObject({ firstWin: true, unlocked: ids[1], next: ids[1] });
    const row = db.sqlite.prepare('SELECT bot_elo FROM bot_games WHERE game_id = ?').get(r.gameId);
    expect(row).toEqual({ bot_elo: 1130 });
    const game = db.sqlite.prepare('SELECT opponent_rating, pgn FROM games WHERE id = ?').get(r.gameId) as { opponent_rating: number; pgn: string };
    expect(game.opponent_rating).toBe(1130);
    expect(game.pgn).toContain('[Event "The Lord of the Board: Radomir"]');
  });

  it('clamps the rating and requires one', async () => {
    const r = await storyWin(ids[0], 99_999);
    expect(db.sqlite.prepare('SELECT bot_elo FROM bot_games WHERE game_id = ?').get(r.gameId)).toEqual({ bot_elo: 3000 });
    await rejects(call('bots.recordGame', alice, { botId: ids[0], userColor: 'white', result: 'win', moves: SCHOLARS }), 400);
  });

  it('closes chapter two to free players, even with chapter one done', async () => {
    for (const id of ids.slice(0, 4)) await storyWin(id);
    const last = await storyWin(ids[3]);
    expect(last.firstWin).toBe(false);
    await rejects(storyWin(ids[4]), 403);
    makeSupporter();
    expect((await storyWin(ids[4])).firstWin).toBe(true);
  });

  it('tells a free player the next challenger without unlocking it', async () => {
    for (const id of ids.slice(0, 3)) await storyWin(id);
    const r = await storyWin(ids[3]);
    expect(r).toMatchObject({ firstWin: true, unlocked: null, next: ids[4] });
  });

  it('never lets a supporter skip ahead', async () => {
    makeSupporter();
    await rejects(storyWin(ids[5]), 403);
  });

  it('reads the current rating from recent rated games, chess.com converted', async () => {
    const add = db.sqlite.prepare(
      `INSERT INTO games (id, user_id, platform, username, opponent, pgn, rated, user_rating, played_at, time_control, external_game_id)
       VALUES (?, 'u-alice', ?, 'a', 'b', '', 1, ?, ?, '600', ?)`,
    );
    for (let i = 0; i < 5; i++) add.run(`g${i}`, 'chess.com', 1200, `2026-11-0${i + 1}T00:00:00.000Z`, `x${i}`);
    add.run('g9', 'lichess', 1900, '2026-11-20T00:00:00.000Z', 'y1');
    const p = await call<Progress>('bots.progress', alice);
    expect(p.story.rating).toMatchObject({ rating: 1600, platform: 'chess.com' });
  });

  it('saves a self rating within range', async () => {
    await rejects(call('bots.setSelfRating', alice, { rating: 100 }), 400);
    await call('bots.setSelfRating', alice, { rating: 1200 });
    expect((await call<Progress>('bots.progress', alice)).story.selfRating).toBe(1200);
  });

  it('offers the deal only to a supporter past Lady Imatra, keeps the first acceptance, and counts solved positions', async () => {
    makeSupporter();
    await rejects(call('bots.acceptDeal', alice), 403);
    for (const id of ids.slice(0, 9)) await storyWin(id);
    const a = await call<{ dealAcceptedAt: string }>('bots.acceptDeal', alice);
    const b = await call<{ dealAcceptedAt: string }>('bots.acceptDeal', alice);
    expect(b.dealAcceptedAt).toBe(a.dealAcceptedAt);
    db.sqlite
      .prepare(`INSERT INTO blunders (id, user_id, fen, kind, times_correct, move_number, played_move, eval_before, eval_after, eval_swing, side_to_move)
         VALUES ('b1', 'u-alice', 'f1', 'tactic', 7, 1, 'e4', 0, 0, 0, 'white'), ('b2', 'u-alice', 'f2', 'opening', 5, 1, 'e4', 0, 0, 0, 'white')`)
      .run();
    const p = await call<Progress>('bots.progress', alice);
    expect(p.story).toMatchObject({ dealAcceptedAt: a.dealAcceptedAt, solved: 12 });
    await storyWin(ids[9]);
    await rejects(call('bots.acceptDeal', alice), 409);
  });

  it('keeps a free player out of the deal', async () => {
    db.sqlite.prepare("INSERT INTO bot_progress (user_id, bot_id, beaten_at, updated_at) VALUES ('u-alice', 'lady-imatra', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')").run();
    await rejects(call('bots.acceptDeal', alice), 403);
  });
});

describe('bots.buyAssist (paid help in a campaign duel)', () => {
  const give = (amount: number) =>
    db.sqlite
      .prepare("INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES (?, 'u-alice', ?, ?, 'treasure', ?, ?)")
      .run(`g-${amount}-${Math.random()}`, amount, amount, `test:${Math.random()}`, new Date().toISOString());
  const buy = (args: Record<string, unknown>) =>
    call<{ charged: number; balance: number }>('bots.buyAssist', alice, { botId: 'radomir', gameKey: 'game-key-1', ply: 4, ...args });

  it('charges a hint and a take-back their prices, once per game and ply', async () => {
    give(100);
    expect(await buy({ kind: 'hint' })).toEqual({ charged: DUEL_ASSIST_PRICES.hint, balance: 100 - DUEL_ASSIST_PRICES.hint });
    // A retried call for the same moment charges nothing more.
    expect(await buy({ kind: 'hint' })).toEqual({ charged: 0, balance: 100 - DUEL_ASSIST_PRICES.hint });
    expect(await buy({ kind: 'takeBack' })).toEqual({ charged: DUEL_ASSIST_PRICES.takeBack, balance: 100 - DUEL_ASSIST_PRICES.hint - DUEL_ASSIST_PRICES.takeBack });
    expect((await buy({ kind: 'hint', ply: 6 })).charged).toBe(DUEL_ASSIST_PRICES.hint);
    const rows = db.sqlite.prepare("SELECT amount, reason, ref FROM gold_ledger WHERE reason LIKE 'duel_%' ORDER BY rowid").all();
    expect(rows).toEqual([
      { amount: -DUEL_ASSIST_PRICES.hint, reason: 'duel_hint', ref: 'radomir:game-key-1:4' },
      { amount: -DUEL_ASSIST_PRICES.takeBack, reason: 'duel_takeback', ref: 'radomir:game-key-1:4' },
      { amount: -DUEL_ASSIST_PRICES.hint, reason: 'duel_hint', ref: 'radomir:game-key-1:6' },
    ]);
  });

  it('refuses when the balance is short, and never goes below zero', async () => {
    give(DUEL_ASSIST_PRICES.hint - 1);
    await rejects(buy({ kind: 'hint' }), 409);
    expect(db.sqlite.prepare("SELECT count(*) AS n FROM gold_ledger WHERE reason = 'duel_hint'").get()).toEqual({ n: 0 });
  });

  it('is for open campaign challengers only', async () => {
    give(500);
    // Checkham City duels (and anything else) are not the campaign.
    await rejects(buy({ botId: BOTS[0].id, kind: 'hint' }), 400);
    // Loche is closed until Radomir is beaten.
    await rejects(buy({ botId: 'loche', kind: 'hint' }), 403);
    await rejects(buy({ kind: 'nudge' }), 400);
    await rejects(buy({ kind: 'hint', gameKey: 'x' }), 400);
    await rejects(buy({ kind: 'hint', ply: -1 }), 400);
  });
});
