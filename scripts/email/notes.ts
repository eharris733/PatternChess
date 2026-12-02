// Weekly report notes (workers/notifier/README.md, feature 3): a short
// note per player, written by Claude from that player's week, stored in D1
// email_notes and shown at the top of Sunday's weekly_report (the Worker's
// facts/note.ts reads the row for the player's local week).
//
//   node scripts/email/notes.ts                      local D1 (.wrangler/state), Claude via the CLI
//   node scripts/email/notes.ts --persist-to DIR     another local state directory
//   node scripts/email/notes.ts --dry --print        write nothing; print the notes (local only!)
//   node scripts/email/notes.ts --writer template    no Claude: template notes only
//   node scripts/email/notes.ts --remote             the real database (GitHub workflow only)
//
// Other flags: --user <id> (one player), --limit N, --batch N (sheets per
// Claude call, default 6), --concurrency N (parallel calls, default 3),
// --now <ISO> (pretend time), --force (rewrite unchanged notes).
//
// Claude runs through the Claude Code CLI on the subscription (`claude -p
// --json-schema`; CLAUDE_CODE_OAUTH_TOKEN in CI), never the paid API. The
// fact sheet carries no ids, names or emails. A note is rewritten only when
// its facts changed (facts_hash) or it was a template note and Claude is
// available. Run it on Saturday: week_start is the player's local Monday,
// and the report goes out on local Sunday.
//
// The repo is public, so GitHub Actions logs are too: this script never logs
// note text or user ids unless --print is given (never pass it in CI).
import { parseArgs } from '../social/env.ts';
import { env } from '../social/env.ts';
import { wranglerDb, type NotesDb } from './d1.ts';
import { buildSheets, factQueries, factsHash, lit, windowFor, type PlayerWeek, type RawWeek } from './noteFacts.ts';
import { claudeGenerator, logSafe, writeNotes, type NoteGenerator } from './noteWriter.ts';

const DAY = 86_400_000;
/** Notes older than this are deleted on each run (they're only read on the Sunday of their week). */
const KEEP_WEEKS = 8;

export interface RunOptions {
  now: Date;
  generator: NoteGenerator | null;
  userIds?: string[];
  limit?: number;
  dry?: boolean;
  force?: boolean;
  batchSize?: number;
  concurrency?: number;
  log?: (msg: string) => void;
  /** Called with every note (for --print and tests). */
  onNote?: (n: { userId: string; weekStart: string; body: string; source: string }) => void;
}

export interface RunSummary {
  players: number;
  unchanged: number;
  written: { claude: number; template: number };
  rejected: number;
}

export async function gather(db: NotesDb, now: Date, userIds?: string[]): Promise<PlayerWeek[]> {
  const q = factQueries(windowFor(now), userIds);
  const raw = {} as RawWeek;
  // Sequential: each is a wrangler process; D1 doesn't mind, the laptop might.
  for (const key of Object.keys(q) as Array<keyof RawWeek>) (raw as unknown as Record<string, unknown[]>)[key] = await db.query(q[key]);
  return buildSheets(raw, now);
}

export function upsertSql(rows: Array<{ userId: string; weekStart: string; body: string; source: string; hash: string }>, nowIso: string): string {
  const stmts: string[] = [];
  for (let i = 0; i < rows.length; i += 50) {
    const values = rows
      .slice(i, i + 50)
      .map((r) => `(${lit(r.userId)}, ${lit(r.weekStart)}, ${lit(r.body)}, ${lit(r.source)}, ${lit(r.hash)}, ${lit(nowIso)})`)
      .join(',\n  ');
    stmts.push(
      `INSERT INTO email_notes (user_id, week_start, body, source, facts_hash, created_at) VALUES\n  ${values}\n` +
        'ON CONFLICT (user_id, week_start) DO UPDATE SET body = excluded.body, source = excluded.source, ' +
        'facts_hash = excluded.facts_hash, created_at = excluded.created_at;',
    );
  }
  return stmts.join('\n');
}

export async function runNotes(db: NotesDb, o: RunOptions): Promise<RunSummary> {
  const log = o.log ?? (() => {});
  let weeks = await gather(db, o.now, o.userIds);
  if (o.limit) weeks = weeks.slice(0, o.limit);
  log(`${weeks.length} players with a week to write about (${db.label})`);

  const earliest = weeks.map((w) => w.weekStart).sort()[0];
  const existing = earliest
    ? await db.query<{ user_id: string; week_start: string; facts_hash: string | null; source: string }>(
        `SELECT user_id, week_start, facts_hash, source FROM email_notes WHERE week_start >= ${lit(earliest)}`,
      )
    : [];
  const have = new Map(existing.map((e) => [`${e.user_id}|${e.week_start}`, e]));
  const todo = weeks
    .map((w) => ({ ...w, hash: factsHash(w.sheet) }))
    .filter((w) => {
      if (o.force) return true;
      const e = have.get(`${w.userId}|${w.weekStart}`);
      // Same facts: keep a Claude note; keep a template note too unless Claude can do better now.
      return !(e && e.facts_hash === w.hash && (e.source === 'claude' || !o.generator));
    });
  log(`${weeks.length - todo.length} unchanged, ${todo.length} to write`);

  const notes = await writeNotes(todo, o.generator, { batchSize: o.batchSize, concurrency: o.concurrency, log });
  const summary: RunSummary = {
    players: weeks.length,
    unchanged: weeks.length - todo.length,
    written: { claude: 0, template: 0 },
    rejected: notes.filter((n) => n.errors.length).length,
  };
  for (const n of notes) {
    summary.written[n.source]++;
    o.onNote?.({ userId: n.item.userId, weekStart: n.item.weekStart, body: n.body, source: n.source });
  }
  // Rejection reasons without the text: which rules (NoteRule codes) Claude tripped, and how often.
  const reasons = new Map<string, number>();
  for (const n of notes) for (const e of n.errors) {
    const rule = e.replace(/^attempt \d+: /, '');
    reasons.set(rule, (reasons.get(rule) ?? 0) + 1);
  }
  for (const [rule, count] of reasons) log(`  rejected ${count}x: ${rule}`);

  if (!o.dry && notes.length) {
    const nowIso = o.now.toISOString();
    const prune = new Date(o.now.getTime() - KEEP_WEEKS * 7 * DAY).toISOString().slice(0, 10);
    await db.exec(
      upsertSql(
        notes.map((n) => ({ userId: n.item.userId, weekStart: n.item.weekStart, body: n.body, source: n.source, hash: n.item.hash })),
        nowIso,
      ) + `\nDELETE FROM email_notes WHERE week_start < ${lit(prune)};`,
    );
  }
  log(
    `${o.dry ? 'dry run, nothing written: ' : 'wrote '}${summary.written.claude} by Claude, ${summary.written.template} from the template` +
      ` (${summary.rejected} needed a retry or the template)`,
  );
  return summary;
}

// --- CLI -----------------------------------------------------------------------------

async function main() {
  const args = parseArgs();
  const remote = args.remote === true;
  if (remote && args.print) throw new Error('--print would put player data in the CI log; run it locally');
  const now = typeof args.now === 'string' ? new Date(args.now) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error(`bad --now: ${String(args.now)}`);
  const dow = now.getUTCDay();
  if (dow !== 6 && dow !== 0) console.warn('[notes] today is neither Saturday nor Sunday (UTC); notes are keyed to this week\'s Monday');
  const writer = (typeof args.writer === 'string' ? args.writer : env('EMAIL_NOTES_WRITER')) ?? 'claude';
  const num = (v: unknown) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined);
  const db = wranglerDb({ remote, persistTo: typeof args['persist-to'] === 'string' ? args['persist-to'] : undefined });
  await runNotes(db, {
    now,
    generator: writer === 'template' ? null : claudeGenerator,
    userIds: typeof args.user === 'string' ? [args.user] : undefined,
    limit: num(args.limit),
    dry: args.dry === true,
    force: args.force === true,
    batchSize: num(args.batch),
    concurrency: num(args.concurrency),
    log: (m) => console.log(`[notes] ${m}`),
    onNote: args.print ? (n) => console.log(`\n[${n.source}] ${n.userId.slice(0, 8)}… week of ${n.weekStart}\n${n.body}`) : undefined,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    // Log-safe only: a wrangler or JSON error can quote query results or note SQL.
    console.error(`[notes] failed: ${logSafe(e)}`);
    process.exit(1);
  });
}
