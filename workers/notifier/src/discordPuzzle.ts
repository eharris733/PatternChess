// The daily puzzle in #daily-puzzle on Discord. The hourly run posts the next
// row of D1 `discord_puzzles` (filled by scripts/discord/queue-puzzles.ts) once
// a day from PUZZLE_HOUR_UTC on, through the channel's webhook (a secret that
// can post in that one channel and nothing else).
//
// At most once a day: the row is claimed for the day first (posted_day is
// UNIQUE). Discord refusing the post releases the claim, so the next hourly run
// tries again. A timeout or dropped connection may still have posted, so that
// claim is kept: a missed day is better than the same puzzle twice.

import type { CheckResult } from './alerts';
import { boardImageUrl } from './board/url';
import { all, first, run } from './db';
import { boardSecret } from './links';

/** 15:00 UTC: morning in the US, afternoon in Europe. A missed hour is caught up later the same day. */
export const PUZZLE_HOUR_UTC = 15;
/** The admin gets an alert below this many queued puzzles. */
export const LOW_QUEUE = 14;
const TIMEOUT_MS = 15_000;
const GOLD = 0xb8862d;

export interface PuzzleEnv {
  DB: D1Database;
  APP_URL: string;
  EMAIL_URL: string;
  LINK_SECRET?: string;
  ADMIN_SECRET?: string;
  DISCORD_PUZZLE_WEBHOOK: string;
}

export interface PuzzleRow {
  seq: number;
  fen: string;
  side: 'white' | 'black';
  answer: string;
  solve_path: string;
}

export type PostResult =
  | { status: 'not-due' | 'already-posted' | 'empty' }
  | { status: 'posted'; seq: number; messageId: string | null };

const COLUMNS = 'seq, fen, side, answer, solve_path';

export function puzzleMessage(row: PuzzleRow, env: Omit<PuzzleEnv, 'DB' | 'DISCORD_PUZZLE_WEBHOOK'>) {
  const url = `${env.APP_URL.replace(/\/$/, '')}${row.solve_path}`;
  const side = row.side === 'white' ? 'White' : 'Black';
  return {
    username: 'PatternChess',
    avatar_url: `${env.APP_URL.replace(/\/$/, '')}/app-icon-512.png`,
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `Daily puzzle: ${side} to move`,
        color: GOLD,
        description: [
          'From a real game, where the winning move was missed.',
          `**[Solve it on the board](${url})**`,
          `Answer: ||${row.answer}||`,
        ].join('\n\n'),
        image: { url: boardImageUrl(env.EMAIL_URL, row.fen, { orientation: row.side }, boardSecret(env)) },
        footer: { text: 'Posting your answer? Hide it like this: ||Nf3||' },
      },
    ],
  };
}

export async function postDailyPuzzle(
  env: PuzzleEnv,
  now: Date,
  opts: { force?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<PostResult> {
  if (!opts.force && now.getUTCHours() < PUZZLE_HOUR_UTC) return { status: 'not-due' };
  const day = now.toISOString().slice(0, 10);
  if (await first(env.DB, 'SELECT seq FROM discord_puzzles WHERE posted_day = ?', [day])) return { status: 'already-posted' };

  const [row] = await all<PuzzleRow>(
    env.DB,
    `UPDATE discord_puzzles SET status = 'posting', posted_day = ?
     WHERE seq = (SELECT seq FROM discord_puzzles WHERE status = 'queued' ORDER BY seq LIMIT 1)
     RETURNING ${COLUMNS}`,
    [day],
  );
  if (!row) return { status: 'empty' };

  const fetchImpl = opts.fetchImpl ?? fetch;
  const res = await fetchImpl(`${env.DISCORD_PUZZLE_WEBHOOK}?wait=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(puzzleMessage(row, env)),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((err) => {
    // Never the webhook URL: it is a secret, and this text is logged and mailed.
    throw new Error(`no answer from Discord for puzzle ${row.seq} (${err instanceof Error ? err.name : 'error'}); check the channel`);
  });
  if (!res.ok) {
    // 4xx = refused, so it is safe to try again; a 5xx may have posted.
    if (res.status < 500) await run(env.DB, "UPDATE discord_puzzles SET status = 'queued', posted_day = NULL WHERE seq = ?", [row.seq]);
    throw new Error(`Discord answered ${res.status} for puzzle ${row.seq}`);
  }
  const body = (await res.json().catch(() => null)) as { id?: string } | null;
  const messageId = body?.id ?? null;
  await run(env.DB, "UPDATE discord_puzzles SET status = 'posted', message_id = ?, posted_at = ? WHERE seq = ?", [
    messageId,
    now.toISOString(),
    row.seq,
  ]);
  return { status: 'posted', seq: row.seq, messageId };
}

/** The next puzzle's message, without posting or claiming it. */
export async function previewNextPuzzle(env: Omit<PuzzleEnv, 'DISCORD_PUZZLE_WEBHOOK'>) {
  const row = await first<PuzzleRow>(env.DB, `SELECT ${COLUMNS} FROM discord_puzzles WHERE status = 'queued' ORDER BY seq LIMIT 1`);
  return row ? { seq: row.seq, message: puzzleMessage(row, env) } : { status: 'empty' };
}

export async function discordQueueCheck(db: D1Database): Promise<CheckResult> {
  const left = (await first<{ n: number }>(db, "SELECT count(*) AS n FROM discord_puzzles WHERE status = 'queued'"))?.n ?? 0;
  return left >= LOW_QUEUE
    ? { id: 'discord-puzzle-queue', ok: true }
    : { id: 'discord-puzzle-queue', ok: false, detail: `${left} daily puzzles left; run npx tsx scripts/discord/queue-puzzles.ts --remote --count 200` };
}
