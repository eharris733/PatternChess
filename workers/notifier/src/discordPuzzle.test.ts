import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { decodeBoardPath } from './board/url';
import { discordQueueCheck, LOW_QUEUE, postDailyPuzzle, previewNextPuzzle, type PuzzleEnv } from './discordPuzzle';
import { boardSecret } from './links';

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const HOOK = 'https://discord.com/api/webhooks/1/secret';
const at = (iso: string) => new Date(iso);
const DUE = at('2027-01-02T15:00:00.000Z');

let db: TestD1;
let env: PuzzleEnv;
const rows = () => db.sqlite.prepare('SELECT seq, status, posted_day, message_id FROM discord_puzzles ORDER BY seq').all();
const ok = () => vi.fn(async () => new Response('{"id":"m1"}'));

beforeEach(async () => {
  db = await openTestD1();
  env = { DB: db, APP_URL: 'https://patternchess.com', EMAIL_URL: 'https://email.patternchess.com', ADMIN_SECRET: 'a', DISCORD_PUZZLE_WEBHOOK: HOOK };
  for (const i of [1, 2])
    db.sqlite
      .prepare("INSERT INTO discord_puzzles (seq, blunder_id, fen, side, answer, solve_path) VALUES (?, ?, ?, 'white', 'Qxf7#', '/p?d=abc')")
      .run(i, `b${i}`, FEN);
});
afterEach(() => vi.restoreAllMocks());

describe('the daily Discord puzzle', () => {
  it('posts one a day, in order, from the posting hour on', async () => {
    const f = ok();
    const post = (iso: string) => postDailyPuzzle(env, at(iso), { fetchImpl: f as unknown as typeof fetch });
    expect(await post('2027-01-02T14:00:00.000Z')).toEqual({ status: 'not-due' });
    expect(await post('2027-01-02T15:00:00.000Z')).toEqual({ status: 'posted', seq: 1, messageId: 'm1' });
    expect(await post('2027-01-02T16:00:00.000Z')).toEqual({ status: 'already-posted' });
    expect(await post('2027-01-03T20:00:00.000Z')).toMatchObject({ status: 'posted', seq: 2 });
    expect(await post('2027-01-04T15:00:00.000Z')).toEqual({ status: 'empty' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('hides the answer, links the board and never pings', async () => {
    const f = ok();
    await postDailyPuzzle(env, DUE, { fetchImpl: f as unknown as typeof fetch });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${HOOK}?wait=true`);
    const msg = JSON.parse(String(init.body));
    expect(msg.allowed_mentions).toEqual({ parse: [] });
    const [e] = msg.embeds;
    expect(e.title).toBe('Daily puzzle: White to move');
    expect(e.description).toContain('||Qxf7#||');
    expect(e.description).toContain('(https://patternchess.com/p?d=abc)');
    expect(decodeBoardPath(new URL(e.image.url).pathname, boardSecret(env))).not.toBeNull();
  });

  it('tries again after a refusal', async () => {
    const no = vi.fn(async () => new Response('{}', { status: 429 })) as unknown as typeof fetch;
    await expect(postDailyPuzzle(env, DUE, { fetchImpl: no })).rejects.toThrow('429');
    expect(rows()[0]).toMatchObject({ status: 'queued', posted_day: null });
    expect(await postDailyPuzzle(env, at('2027-01-02T16:00:00.000Z'), { fetchImpl: ok() as unknown as typeof fetch })).toMatchObject({ seq: 1 });
  });

  it('never risks a double post after a timeout, and keeps the webhook out of the error', async () => {
    const drop = vi.fn(async () => Promise.reject(new TypeError(`fetch failed: ${HOOK}`))) as unknown as typeof fetch;
    const err = await postDailyPuzzle(env, DUE, { fetchImpl: drop }).catch((e: Error) => e);
    expect(String(err)).not.toContain('secret');
    expect(rows()[0]).toMatchObject({ status: 'posting', posted_day: '2027-01-02' });
    expect(await postDailyPuzzle(env, at('2027-01-02T16:00:00.000Z'), { fetchImpl: ok() as unknown as typeof fetch })).toEqual({ status: 'already-posted' });
  });

  it('previews without claiming, and warns when the queue runs low', async () => {
    expect(await previewNextPuzzle(env)).toMatchObject({ seq: 1 });
    expect(rows()[0]).toMatchObject({ status: 'queued' });
    expect(await discordQueueCheck(env.DB)).toMatchObject({ ok: false });
    for (let i = 3; i <= LOW_QUEUE; i++)
      db.sqlite.prepare("INSERT INTO discord_puzzles (seq, blunder_id, fen, side, answer, solve_path) VALUES (?, ?, ?, 'white', 'x', '/p')").run(i, `b${i}`, FEN);
    expect(await discordQueueCheck(env.DB)).toEqual({ id: 'discord-puzzle-queue', ok: true });
  });
});
