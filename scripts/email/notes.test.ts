// The weekly note job (feature 3): the guardrails, the template, the
// Claude/retry/template loop, and a full run against the real D1 schema with
// a fake generator, read back by the Worker's noteLoader.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from '../../functions/_shared/rpc/testD1';
import { noteLoader } from '../../workers/notifier/src/facts/note';
import type { CandidateFacts, LoaderRow } from '../../workers/notifier/src/facts/types';
import type { NotesDb } from './d1';
import { allowedNumbers, factsHash, type NoteSheet } from './noteFacts';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeGenerator, logSafe, LogSafeError, NOTE_RULES, notesPrompt, templateNote, validateNote, writeNotes, type NoteGenerator } from './noteWriter';
import { runNotes, upsertSql } from './notes';

const SHEET: NoteSheet = {
  thisWeek: { daysTrained: 5, positionsAttempted: 48, positionsSolvedFirstTry: 39, minutesTraining: 62, newlyMastered: 3, gamesPlayed: 9 },
  weekBefore: { daysTrained: 3, positionsSolvedFirstTry: 24, gamesPlayed: 11 },
  currentStreakDays: 12,
  ratingChange: { timeControl: 'blitz', points: 18 },
  mostCommonNewBlunder: 'Missed fork',
  mostDrilledPattern: { pattern: 'Missed fork', solvedFirstTry: 9, positionsDrilled: 12 },
  firstTryMissesByPhase: { endgame: 4, middlegame: 2 },
  toughestPosition: { timesMissed: 3, phase: 'endgame', opening: 'Caro-Kann Defense' },
  mostPlayedOpening: { name: 'Caro-Kann Defense', games: 6 },
  path: { rungsClimbedThisWeek: 1, positionsToNextRung: 38 },
  personalBests: ['most positions solved in a week'],
  positionsDueNow: 23,
};

const QUIET: NoteSheet = {
  ...SHEET,
  thisWeek: { daysTrained: 1, positionsAttempted: 4, positionsSolvedFirstTry: 2, minutesTraining: 6, newlyMastered: 0, gamesPlayed: 0 },
  ratingChange: null,
  mostCommonNewBlunder: null,
  mostDrilledPattern: null,
  firstTryMissesByPhase: {},
  toughestPosition: null,
  mostPlayedOpening: null,
  path: { rungsClimbedThisWeek: 0, positionsToNextRung: 6 },
  personalBests: [],
};

const GOOD =
  'Forks were your theme this week: 9 of 12 solved on the first try, and your misses clustered in the endgame. Next week, play out one endgame before your positions each day, so those king walks start to feel familiar.';

const errorsOf = (note: string, sheet = SHEET) => {
  const r = validateNote(note, sheet);
  return r.ok ? [] : r.errors;
};

describe('validateNote', () => {
  it('accepts a specific note built from the facts', () => {
    expect(validateNote(GOOD, SHEET)).toEqual({ ok: true, note: GOOD });
    expect(errorsOf('Your blitz rating moved 18 points and the Caro-Kann Defense showed up in 6 games. Next week, review your Caro-Kann exits in Openings before you play.')).toEqual([]);
  });

  it('rejects numbers and number words that are not in the facts', () => {
    expect(errorsOf(GOOD.replace('9 of 12', '9 of 13'))).toContain('the number 13 is not in the facts');
    expect(errorsOf(`${GOOD} Aim for fourteen.`)).toContain('"fourteen" is a number not in the facts');
    expect(errorsOf(GOOD.replace('9 of 12', '75% of them'))[0]).toMatch(/no %/);
  });

  it('rejects names that are not in the facts, and real players or other sites', () => {
    expect(errorsOf(GOOD.replace('in the endgame', 'in the Sicilian'))).toContain('"Sicilian" looks like a name that is not in the facts');
    expect(errorsOf(`${GOOD} Even Magnus misses forks.`).join()).toMatch(/magnus/i);
    expect(errorsOf(GOOD.replace('each day', 'on lichess each day')).join()).toMatch(/other chess sites/);
  });

  it('rejects emoji, ELO, links, squares, greetings and sign-offs', () => {
    expect(errorsOf(`${GOOD} \u{1F525}`)).toContain('no emoji');
    expect(errorsOf(GOOD.replace('this week', 'this week (+18 ELO)')).join()).toMatch(/Elo/);
    expect(errorsOf(`${GOOD} See patternchess.com/path.`).join()).toMatch(/no links/);
    expect(errorsOf(GOOD.replace('the endgame', 'the endgame after Kd2')).join()).toMatch(/squares/);
    expect(errorsOf(`Hi there, ${GOOD}`).join()).toMatch(/greeting/);
    expect(errorsOf(`${GOOD} Cheers`).join()).toMatch(/sign-off/);
  });

  it('rejects selling, guilt and AI talk', () => {
    expect(errorsOf(`${GOOD} Supporters get unlimited positions.`).join()).toMatch(/selling/);
    expect(errorsOf(`${GOOD} A lazy week otherwise.`).join()).toMatch(/guilt/);
    expect(errorsOf(`${GOOD} As an AI, I noticed this.`).join()).toMatch(/AI/);
  });

  it('rejects the "it\'s not X, it\'s Y" pattern', () => {
    const contrast = 'contrast';
    expect(errorsOf("It's not about speed, it's about seeing the fork first. Next week, drill your 23 due positions before you play.").join()).toMatch(contrast);
    expect(errorsOf('Training is not just reps, but attention to the endgame. Next week, play out one endgame each day you train.').join()).toMatch(contrast);
    expect(errorsOf(GOOD).join()).not.toMatch(contrast);
  });

  it('length limits', () => {
    expect(errorsOf('Nice week. Keep going.')[0]).toMatch(/at least/);
    expect(errorsOf(`${GOOD} ${GOOD}`)[0]).toMatch(/max 60/);
  });

  it('no Elo talk without a rating in the facts', () => {
    expect(errorsOf('Your Elo moved this week and the endgame misses dropped. Next week, play out one endgame before your positions each day you train.', QUIET).join()).toMatch(/no rating/);
  });

  it('allowedNumbers = every number in the sheet, plus 1', () => {
    expect(allowedNumbers(QUIET)).toEqual([0, 1, 2, 3, 4, 6, 11, 12, 23, 24]);
  });
});

describe('templateNote', () => {
  const variants: NoteSheet[] = [
    SHEET,
    { ...SHEET, mostDrilledPattern: null },
    { ...SHEET, mostDrilledPattern: null, toughestPosition: null },
    QUIET,
  ];
  it('every branch passes its own checks', () => {
    const notes = variants.map(templateNote);
    expect(new Set(notes).size).toBe(4);
    for (const [i, s] of variants.entries()) expect(errorsOf(notes[i], s)).toEqual([]);
  });
});

describe('writeNotes', () => {
  const items = [{ sheet: SHEET }, { sheet: QUIET }];

  it("keeps Claude's note when it passes; retries a rejected one with the reasons", async () => {
    const calls: Array<{ keys: string[]; errors: number }> = [];
    const gen: NoteGenerator = async (reqs) => {
      calls.push({ keys: reqs.map((r) => r.key), errors: reqs.filter((r) => r.previousErrors?.length).length });
      return new Map(reqs.map((r) => [r.key, r.previousErrors ? 'Your first-try solves held up on a quiet week. Next week, add one more short session on a day you usually skip.' : r.sheet === SHEET ? GOOD : 'Great week, Magnus would be proud!']));
    };
    const out = await writeNotes(items, gen, { batchSize: 6 });
    expect(out.map((n) => n.source)).toEqual(['claude', 'claude']);
    // Rule codes only (they reach the public log), never the note's words.
    expect(out[1].errors).toContain('attempt 1: people-or-sites');
    expect(out[1].errors.join()).not.toMatch(/magnus/i);
    expect(calls).toEqual([{ keys: ['p1', 'p2'], errors: 0 }, { keys: ['p1'], errors: 1 }]);
  });

  it('falls back to the template after two rejections', async () => {
    const gen = vi.fn<NoteGenerator>(async (reqs) => new Map(reqs.map((r) => [r.key, 'Supporters get more. Upgrade now for unlimited training every single day.'])));
    const out = await writeNotes(items, gen);
    expect(out.map((n) => n.source)).toEqual(['template', 'template']);
    expect(out[0].body).toBe(templateNote(SHEET));
    expect(gen).toHaveBeenCalledTimes(2);
  });

  it('stops calling a generator that throws', async () => {
    const gen = vi.fn<NoteGenerator>(async () => {
      throw new Error('not logged in');
    });
    const out = await writeNotes([...items, ...items, ...items], gen, { batchSize: 2, concurrency: 1 });
    expect(out.every((n) => n.source === 'template')).toBe(true);
    expect(gen).toHaveBeenCalledTimes(1);
  });

  it('logs only error classes for a failing generator, never its message', async () => {
    const lines: string[] = [];
    const gen: NoteGenerator = async () => {
      throw new Error('Unexpected token "Forks were your theme this week: 9 of 12"');
    };
    await writeNotes(items, gen, { log: (m) => lines.push(m) });
    expect(lines.join('\n')).toContain('claude unavailable, using templates from here: Error');
    expect(lines.join('\n')).not.toMatch(/Forks|9 of 12/);
  });

  it('every rejection carries a known rule code', () => {
    for (const note of ['Great week, Magnus would be proud!', `${GOOD} Aim for fourteen.`, `Hi there, ${GOOD} \u{1F525}`, '']) {
      const r = validateNote(note, SHEET);
      expect(r.ok).toBe(false);
      if (!r.ok) for (const rule of r.rules) expect(NOTE_RULES).toContain(rule);
    }
  });

  it('logSafe keeps fixed messages and drops anything else', () => {
    expect(logSafe(new LogSafeError('claude timed out'))).toBe('claude timed out');
    const exec = Object.assign(new Error('Command failed: npx wrangler d1 execute --command SELECT … 39 positions'), { code: 'ENOENT' });
    expect(logSafe(exec)).toBe('Error (ENOENT)');
    expect(logSafe(new SyntaxError('Unexpected token N in "Next week, …"'))).toBe('SyntaxError');
    expect(logSafe('a string')).toBe('string');
  });

  describe('the Claude CLI wrapper', () => {
    let dir: string;
    const fakeClaude = (stdout: string) => {
      dir = mkdtempSync(join(tmpdir(), 'pc-fake-claude-'));
      const bin = join(dir, 'claude');
      writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdin.resume();\nprocess.stdin.on('end', () => { process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write('echo: Forks were your theme'); });\n`);
      chmodSync(bin, 0o755);
      vi.stubEnv('CLAUDE_BIN', bin);
    };
    afterEach(() => {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    });
    const failure = async () => {
      try {
        await claudeGenerator([{ key: 'p1', sheet: SHEET }]);
      } catch (e) {
        return e;
      }
      throw new Error('expected a failure');
    };

    it('never quotes the output in its errors (JSON.parse messages would)', async () => {
      fakeClaude('Forks were your theme this week: 9 of 12 solved');
      const e = await failure();
      expect(e).toBeInstanceOf(LogSafeError);
      expect(logSafe(e)).toMatch(/^claude exited 0: output is not JSON \(stdout \d+ B, stderr \d+ B\)$/);
      expect(logSafe(e)).not.toMatch(/Forks|9 of 12/);
    });

    it('never quotes the result of a reported error', async () => {
      fakeClaude(JSON.stringify({ is_error: true, result: 'Forks were your theme this week: 9 of 12' }));
      expect(logSafe(await failure())).toMatch(/^claude exited 0: reported an error/);
    });

    it('still returns the notes when the output is good', async () => {
      fakeClaude(JSON.stringify({ structured_output: { notes: [{ key: 'p1', note: GOOD }] } }));
      expect(await claudeGenerator([{ key: 'p1', sheet: SHEET }])).toEqual(new Map([['p1', GOOD]]));
    });
  });

  it('batches the sheets with opaque keys and never a user id', async () => {
    const prompt = notesPrompt([{ key: 'p1', sheet: SHEET }]);
    expect(prompt).toContain('"key": "p1"');
    expect(prompt).toContain('"allowedNumbers"');
    expect(prompt).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});

// --- full run on the real schema ---------------------------------------------------

const H = 3_600_000;
const D = 24 * H;
// Saturday 2026-11-28 18:00 UTC (the workflow's slot).
const NOW = new Date('2026-11-28T18:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let db: TestD1;
let n = 0;

function insert(table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  db.sqlite.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as string | number | null));
}

function addPlayer(id: string, opts: { email?: string; profile?: Record<string, unknown>; trainedAgo?: number | null } = {}) {
  insert('user', { id, name: id, email: opts.email ?? `${id.slice(0, 4)}@example.com`, emailVerified: 1, createdAt: ago(90 * D), updatedAt: ago(90 * D) });
  insert('profiles', { id, created_at: ago(90 * D), timezone: 'America/New_York', referral_code: `r${++n}`, current_streak_days: 4, ...opts.profile });
  if (opts.trainedAgo !== null) {
    const t = opts.trainedAgo ?? D;
    insert('training_sessions', { id: `s${++n}`, user_id: id, started_at: ago(t), ended_at: ago(t - 20 * 60_000), local_date: '2026-11-27', blunders_attempted: 12, blunders_correct: 9 });
  }
}

const sqliteDb = (): NotesDb => ({
  label: 'test D1',
  async query<T>(sql: string) {
    return db.sqlite.prepare(sql).all() as T[];
  },
  async exec(sql: string) {
    db.sqlite.exec(sql);
  },
});

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';

describe('runNotes', () => {
  beforeEach(async () => {
    db = await openTestD1();
    n = 0;
  });

  const fake: NoteGenerator = async (reqs) =>
    new Map(reqs.map((r) => [r.key, `You solved ${r.sheet.thisWeek.positionsSolvedFirstTry} positions on the first try this week. Next week, play out one endgame before your positions each day you train.`]));

  it('writes one note per eligible player for their local week, then skips unchanged ones', async () => {
    addPlayer(A);
    addPlayer(B, { profile: { timezone: 'Pacific/Kiritimati' } }); // already Sunday there: same week
    addPlayer('cccccccc-0000-4000-8000-000000000003', { profile: { email_opt_in: 0 } });
    addPlayer('dddddddd-0000-4000-8000-000000000004', { profile: { email_reports: 'off' } });
    addPlayer('eeeeeeee-0000-4000-8000-000000000005', { profile: { locale: 'es' } });
    addPlayer('ffffffff-0000-4000-8000-000000000006', { email: 'ffff@lichess.invalid' }); // no address
    addPlayer('99999999-0000-4000-8000-000000000007', { trainedAgo: 20 * D }); // nothing recent

    const s1 = await runNotes(sqliteDb(), { now: NOW, generator: fake });
    expect(s1).toEqual({ players: 2, unchanged: 0, written: { claude: 2, template: 0 }, rejected: 0 });
    const rows = db.sqlite.prepare('SELECT user_id, week_start, body, source, facts_hash FROM email_notes ORDER BY user_id').all() as Array<Record<string, string>>;
    expect(rows.map((r) => [r.user_id, r.week_start, r.source])).toEqual([
      [A, '2026-11-23', 'claude'],
      [B, '2026-11-23', 'claude'],
    ]);
    expect(rows[0].body).toContain('You solved 9 positions');
    expect(rows[0].facts_hash).toMatch(/^[0-9a-f]{32}$/);

    const s2 = await runNotes(sqliteDb(), { now: NOW, generator: fake });
    expect(s2).toMatchObject({ players: 2, unchanged: 2, written: { claude: 0, template: 0 } });

    // New training changes the facts: that player's note is rewritten.
    insert('training_sessions', { id: `s${++n}`, user_id: A, started_at: ago(H), ended_at: ago(H - 600_000), local_date: '2026-11-28', blunders_attempted: 5, blunders_correct: 5 });
    const s3 = await runNotes(sqliteDb(), { now: NOW, generator: fake });
    expect(s3).toMatchObject({ unchanged: 1, written: { claude: 1 } });
    expect((db.sqlite.prepare('SELECT body FROM email_notes WHERE user_id = ?').get(A) as { body: string }).body).toContain('You solved 14 positions');
  });

  it("a template note is retried once Claude is back; dry runs write nothing", async () => {
    addPlayer(A);
    await runNotes(sqliteDb(), { now: NOW, generator: null });
    expect((db.sqlite.prepare('SELECT source FROM email_notes').get() as { source: string }).source).toBe('template');
    expect(await runNotes(sqliteDb(), { now: NOW, generator: null })).toMatchObject({ unchanged: 1 });
    await runNotes(sqliteDb(), { now: NOW, generator: fake, dry: true });
    expect((db.sqlite.prepare('SELECT source FROM email_notes').get() as { source: string }).source).toBe('template');
    await runNotes(sqliteDb(), { now: NOW, generator: fake });
    expect((db.sqlite.prepare('SELECT source FROM email_notes').get() as { source: string }).source).toBe('claude');
  });

  it("the Worker's noteLoader shows Saturday's note in Sunday's report", async () => {
    addPlayer(A);
    await runNotes(sqliteDb(), { now: NOW, generator: fake });
    const sunday = new Date('2026-11-29T23:00:00.000Z'); // Sunday 18:00 in New York
    const row: LoaderRow = { userId: A, facts: { id: A, timezone: 'America/New_York' } as CandidateFacts, decision: { kind: 'weekly_report' } as LoaderRow['decision'], kind: 'weekly_report' };
    const got = await noteLoader.load(db as unknown as D1Database, [row], sunday);
    expect(got.get(A)).toMatchObject({ source: 'claude' });
    expect(got.get(A)?.body).toContain('You solved 9 positions');
  });

  it('prunes notes older than eight weeks', async () => {
    addPlayer(A);
    insert('email_notes', { user_id: A, week_start: '2026-09-07', body: 'old', source: 'template' });
    await runNotes(sqliteDb(), { now: NOW, generator: fake });
    expect(db.sqlite.prepare('SELECT week_start FROM email_notes').all()).toEqual([{ week_start: '2026-11-23' }]);
  });
});

describe('upsertSql', () => {
  it('quotes values and chunks by 50 rows', () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ userId: `u${i}`, weekStart: '2026-11-23', body: "it's fine", source: 'claude', hash: 'h' }));
    const sql = upsertSql(rows, '2026-11-28T18:00:00.000Z');
    expect(sql.match(/INSERT INTO email_notes/g)).toHaveLength(2);
    expect(sql).toContain("'it''s fine'");
  });

  it('factsHash changes with the facts', () => {
    expect(factsHash(SHEET)).not.toBe(factsHash(QUIET));
    expect(factsHash(SHEET)).toBe(factsHash({ ...SHEET }));
  });
});
