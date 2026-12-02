// Writing the weekly notes (feature 3): Claude writes them from the fact
// sheets, the guardrails here check every number and name against the facts,
// and a template note takes over when Claude fails twice (or isn't there).
// Same shape as scripts/social/script.ts.
//
// Claude runs through the Claude Code CLI (`claude -p`) on the owner's
// subscription, never the paid API: locally the CLI's own login, in GitHub
// Actions CLAUDE_CODE_OAUTH_TOKEN (made once with `claude setup-token`).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from '../social/env.ts';
import { allowedNumbers, sheetWords, type NoteSheet } from './noteFacts.ts';

export const MAX_WORDS = 60;
export const MIN_WORDS = 12;

// --- guardrails -------------------------------------------------------------------

/** Proper nouns a note may always use (the product, colours, days, app sections). */
const ALWAYS_OK = new Set(
  [
    'patternchess', 'elo', 'white', 'black',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'i', 'train', 'vault', 'openings', 'endgames', 'path',
  ],
);

const NUMBER_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  twice: 2, double: 2, triple: 3, half: 0.5, dozen: 12,
};

const BANNED_PEOPLE_SITES =
  /\b(magnus|carlsen|hikaru|nakamura|gotham\w*|levy|rozman|niemann|naroditsky|caruana|ding|nepo\w*|chess\.com|chesscom|lichess|chessable|chessbase|aimchess)\b/i;
const MARKETING =
  /\b(supporters?|support us|subscri\w+|upgrade\w*|premium|unlimited|discount\w*|on sale|prices?|pricing|pay for|patron|free trial|sign up|buy|go pro)\b/i;
const GUILT = /\b(lazy|laziness|disappoint\w*|shame\w*|guilt\w*|slack\w*|should have|you failed|failure|only managed|pathetic|bad week|poor week|terrible|awful)\b/i;
const AI_TALK = /\b(as an ai|language model|claude|chatgpt|openai|anthropic|assistant)\b/i;
const GREETING = /^\s*(hi|hey|hello|dear|greetings)\b/i;
const SIGN_OFF = /\b(cheers|regards|best wishes|sincerely|your coach)\W*$/i;
/** "it's not X, it's Y" and its cousins (memory: feedback_no_contrastive_pattern). */
const CONTRAST = [
  /\b(?:it'?s|it is|this is|that'?s|that is|this was|that was|it was)\s+not\b[^.!?]{0,60}?[,;:—–-]\s*(?:it'?s|it is|it was|but)\b/i,
  /\bnot\s+(?:just|only|merely|simply)\b[^.!?]{0,60}?[,;—–-]?\s*but\b/i,
  /\b(?:isn'?t|wasn'?t)\s+(?:about\s+)?[^.!?]{1,50}?[,;—–-]\s*(?:it'?s|it was|but)\b/i,
  /\bless about\b[^.!?]*\bmore about\b/i,
];

export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * The checker's rules, as fixed codes: the only thing about a rejected note
 * that may reach a log (the repo is public, and so are its Actions logs).
 * The messages (`errors`) quote the note and the facts: they go back to
 * Claude in the retry prompt and nowhere else.
 */
export const NOTE_RULES = [
  'missing', 'too-long', 'too-short', 'emoji', 'elo-case', 'symbols', 'links', 'greeting', 'sign-off',
  'people-or-sites', 'selling', 'guilt', 'ai-talk', 'contrast', 'squares', 'number-not-in-facts',
  'number-word-not-in-facts', 'elo-without-rating', 'name-not-in-facts',
] as const;
export type NoteRule = (typeof NOTE_RULES)[number];

export type CheckedNote = { ok: true; note: string } | { ok: false; errors: string[]; rules: NoteRule[] };

/** Pure: can this note go out under our name for this sheet? */
export function validateNote(raw: unknown, sheet: NoteSheet): CheckedNote {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, errors: ['note: missing'], rules: ['missing'] };
  const text = raw.trim().replace(/\s+/g, ' ');
  const errors: string[] = [];
  const rules: NoteRule[] = [];
  const fail = (rule: NoteRule, message: string) => {
    errors.push(message);
    rules.push(rule);
  };
  const n = words(text);
  if (n > MAX_WORDS) fail('too-long', `note: ${n} words, max ${MAX_WORDS}`);
  if (n < MIN_WORDS) fail('too-short', `note: ${n} words, at least ${MIN_WORDS}`);
  if (/\p{Extended_Pictographic}/u.test(text)) fail('emoji', 'no emoji');
  if (/\bELO\b|\belo\b/.test(text)) fail('elo-case', 'write "Elo", never "ELO"/"elo"');
  if (/[%#@$*_<>[\]{}]/.test(text)) fail('symbols', 'no %, #, @, $, markup or brackets (no percentages, hashtags, handles or prices)');
  if (/https?:|www\.|\.com\b/i.test(text)) fail('links', 'no links or sites');
  if (GREETING.test(text)) fail('greeting', 'no greeting (the email already says hi)');
  if (SIGN_OFF.test(text)) fail('sign-off', 'no sign-off');
  for (const [re, rule, what] of [
    [BANNED_PEOPLE_SITES, 'people-or-sites', 'real players, streamers or other chess sites'],
    [MARKETING, 'selling', 'selling (support, subscriptions, prices, upgrades)'],
    [GUILT, 'guilt', 'guilt or scolding'],
    [AI_TALK, 'ai-talk', 'talk about AI or assistants'],
  ] as const) {
    const m = re.exec(text);
    if (m) fail(rule, `"${m[0]}" is not allowed (no ${what})`);
  }
  if (CONTRAST.some((re) => re.test(text))) fail('contrast', 'no "it\'s not X, it\'s Y" / "not just X, but Y" contrast: state it directly');
  if (/(?<![a-z])[a-h][1-8]\b|[KQRBN]x?[a-h][1-8]|\bO-O/.test(text)) fail('squares', 'no squares or moves (the facts have none)');

  const nums = allowedNumbers(sheet);
  for (const m of text.matchAll(/\d[\d,.]*/g)) {
    const v = Number(m[0].replace(/,/g, '').replace(/\.$/, ''));
    if (!nums.includes(v)) fail('number-not-in-facts', `the number ${m[0].replace(/[.,]$/, '')} is not in the facts`);
  }
  for (const m of text.toLowerCase().matchAll(/\b[a-z]+\b/g)) {
    const v = NUMBER_WORDS[m[0]];
    if (v !== undefined && !nums.includes(v)) fail('number-word-not-in-facts', `"${m[0]}" is a number not in the facts`);
  }
  if (/\bElo\b/.test(text) && !sheet.ratingChange) fail('elo-without-rating', 'no rating in the facts, so no Elo');

  // Names: a capitalised word that doesn't start a sentence must come from the facts.
  const vocab = sheetWords(sheet);
  for (const m of text.matchAll(/[A-Za-z][A-Za-z'’]*/g)) {
    const w = m[0];
    if (w[0] !== w[0].toUpperCase()) continue;
    const before = text.slice(0, m.index).trimEnd();
    if (!before || /[.!?:;"“(—–-]$/.test(before)) continue; // sentence or clause start
    const parts = w.toLowerCase().replace(/['’]s$/, '').split(/['’]/);
    if (parts.every((p) => vocab.has(p) || ALWAYS_OK.has(p))) continue;
    fail('name-not-in-facts', `"${w}" looks like a name that is not in the facts`);
  }
  return errors.length ? { ok: false, errors: [...new Set(errors)], rules: [...new Set(rules)] } : { ok: true, note: text };
}

/**
 * An error whose message is safe for a public log: fixed words, codes and
 * counts, never note text, fact values or tool output.
 */
export class LogSafeError extends Error {
  override name = 'LogSafeError';
}

/** What of an error may go into a public log: a LogSafeError's message, else only its class and code. */
export function logSafe(e: unknown): string {
  if (e instanceof LogSafeError) return e.message;
  if (e instanceof Error) {
    const code = (e as { code?: unknown }).code;
    return `${e.name}${typeof code === 'string' || typeof code === 'number' ? ` (${code})` : ''}`;
  }
  return typeof e;
}

// --- template ---------------------------------------------------------------------

/** A plain note from the sheet, for when Claude is unavailable or fails twice. Must pass validateNote. */
export function templateNote(s: NoteSheet): string {
  const p = s.mostDrilledPattern;
  if (p && p.positionsDrilled >= 3) {
    return `${p.pattern} was the pattern you drilled most this week, with ${p.solvedFirstTry} of ${p.positionsDrilled} solved on the first try. Next week, take one extra look for it before each move in your own games.`;
  }
  if (s.toughestPosition) {
    return `One position has now beaten you ${s.toughestPosition.timesMissed} times, and it will come back soon. Next week, when it does, slow down and check every capture and check before you move.`;
  }
  if (s.thisWeek.daysTrained >= 4) {
    return `${s.thisWeek.daysTrained} days of training this week. That rhythm is what makes patterns stick. Next week, keep the same time of day and add one endgame play-out to it.`;
  }
  return 'Every position you solved this week comes back later, at a wider gap. Next week, try to train on one more day than this week; a short session counts.';
}

// --- Claude -----------------------------------------------------------------------

export const NOTES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['notes'],
  properties: {
    notes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'note'],
        properties: { key: { type: 'string' }, note: { type: 'string' } },
      },
    },
  },
} as const;

export const SYSTEM_PROMPT = `You write the short personal note at the top of a chess player's weekly report email from PatternChess. PatternChess turns the blunders from a player's own online games into puzzles that come back at widening gaps until the right move is automatic, and adds opening reviews and endgame play-outs.

Write like a coach who looked closely at this player's week: specific, warm, direct and chess-literate. Two or three sentences, at most ${MAX_WORDS} words.
- Pick the one or two facts that say the most about this week (a pattern, the toughest position, a phase where the misses cluster, the rating move, a record, the path).
- End with exactly one concrete suggestion for next week, something they can do in PatternChess or in their own games.
- The report under your note already lists the totals (days trained, positions solved, games, minutes). Use them to judge the week, and don't recite them.

Rules:
- Use only the facts given. The only numbers you may write are in allowedNumbers. Never invent statistics, percentages, ratings, openings, moves or names.
- Each fact stands alone: don't link two facts the sheet doesn't link (the most common new blunder, the drilled pattern, the misses by phase and the toughest position are separate counts).
- Talk to the player as "you". No greeting, no sign-off, no names.
- Write "Elo", never "ELO". No emoji, hashtags, links or percentages.
- No guilt or scolding: a quiet week is just a quiet week.
- Never sell anything: no supporting, subscriptions, upgrades, prices or plans.
- Say things directly. Never use the "it's not X, it's Y" or "not just X, but Y" construction.
- Never mention other chess sites, streamers or players.

You get several players' fact sheets at once, each with a key. Return one note per key.`;

export interface NoteRequest {
  /** Opaque per-batch key ('p1' …); never a user id. */
  key: string;
  sheet: NoteSheet;
  previousNote?: string;
  previousErrors?: string[];
}

/** Writes notes for a batch: key -> note text (missing keys count as failures). */
export type NoteGenerator = (requests: readonly NoteRequest[]) => Promise<Map<string, string>>;

export function notesPrompt(requests: readonly NoteRequest[]): string {
  const sheets = requests.map((r) => ({
    key: r.key,
    facts: r.sheet,
    allowedNumbers: allowedNumbers(r.sheet),
    ...(r.previousErrors?.length ? { yourPreviousNote: r.previousNote ?? null, rejectedBecause: r.previousErrors } : {}),
  }));
  const retry = requests.some((r) => r.previousErrors?.length)
    ? '\n\nSome of these were rejected by the checker before: fix every reason listed in rejectedBecause.'
    : '';
  return `Write the weekly note for each player below.${retry}\n\nFact sheets (JSON):\n${JSON.stringify(sheets, null, 2)}`;
}

function runClaude(prompt: string, timeoutMs = 300_000): Promise<unknown> {
  // An empty working directory, so no project CLAUDE.md or settings ride along.
  const cwd = mkdtempSync(join(tmpdir(), 'pc-notes-'));
  const bin = env('CLAUDE_BIN') ?? 'claude';
  const args = [
    '-p',
    '--model', env('EMAIL_NOTES_MODEL') ?? 'sonnet',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(NOTES_SCHEMA),
    '--tools', '',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--system-prompt', SYSTEM_PROMPT,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new LogSafeError('claude timed out'));
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    const done = () => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
    };
    child.on('error', (e) => {
      done();
      reject(e);
    });
    child.on('close', (code) => {
      done();
      // Only the exit code, what went wrong and byte counts: the output can
      // hold notes and the fact sheets (and JSON.parse errors quote it).
      const sizes = `stdout ${out.length} B, stderr ${err.length} B`;
      let res: { is_error?: boolean; result?: string; structured_output?: unknown };
      try {
        res = JSON.parse(out);
      } catch {
        return reject(new LogSafeError(`claude exited ${code}: output is not JSON (${sizes})`));
      }
      if (res.is_error) return reject(new LogSafeError(`claude exited ${code}: reported an error (${sizes})`));
      if (res.structured_output !== undefined) return resolve(res.structured_output);
      try {
        resolve(JSON.parse(res.result ?? ''));
      } catch {
        reject(new LogSafeError(`claude exited ${code}: result is not JSON (${sizes})`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** The real generator: one Claude Code CLI call per batch. */
export const claudeGenerator: NoteGenerator = async (requests) => {
  const res = (await runClaude(notesPrompt(requests))) as { notes?: Array<{ key?: unknown; note?: unknown }> } | null;
  const out = new Map<string, string>();
  for (const n of res?.notes ?? []) if (typeof n.key === 'string' && typeof n.note === 'string') out.set(n.key, n.note);
  return out;
};

// --- the loop ---------------------------------------------------------------------

export interface WrittenNote<T> {
  item: T;
  body: string;
  source: 'claude' | 'template';
  /**
   * Why Claude's attempts were rejected, as `attempt <n>: <NoteRule>` (or
   * `generator-failed`): log-safe, never the note text or a fact value.
   */
  errors: string[];
}

function batches<T>(xs: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

async function pool<T>(tasks: Array<() => Promise<T>>, concurrency: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, worker));
  return out;
}

/**
 * Claude first (batched; every rejected note gets one retry with the
 * checker's reasons), then the template. `generator: null` = template only.
 * A generator that throws (CLI missing, auth, network) is not called again
 * this run: the rest fall back to templates.
 */
export async function writeNotes<T extends { sheet: NoteSheet }>(
  items: readonly T[],
  generator: NoteGenerator | null,
  opts: { batchSize?: number; concurrency?: number; log?: (msg: string) => void } = {},
): Promise<WrittenNote<T>[]> {
  const batchSize = opts.batchSize ?? 6;
  const concurrency = opts.concurrency ?? 3;
  const log = opts.log ?? (() => {});
  const state = items.map((item) => ({ item, note: null as string | null, last: undefined as string | undefined, errors: [] as string[], lastErrors: [] as string[] }));
  let broken = !generator;

  for (let attempt = 1; attempt <= 2 && !broken; attempt++) {
    const todo = state.filter((s) => s.note === null);
    if (!todo.length) break;
    const tasks = batches(todo, batchSize).map((group) => async () => {
      if (broken) return;
      const requests: NoteRequest[] = group.map((s, i) => ({
        key: `p${i + 1}`,
        sheet: s.item.sheet,
        ...(attempt > 1 ? { previousNote: s.last, previousErrors: s.lastErrors } : {}),
      }));
      let got: Map<string, string>;
      try {
        got = await generator!(requests);
      } catch (e) {
        broken = true;
        log(`claude unavailable, using templates from here: ${logSafe(e)}`);
        for (const s of group) s.errors.push(`attempt ${attempt}: generator-failed`);
        return;
      }
      group.forEach((s, i) => {
        const raw = got.get(`p${i + 1}`);
        const checked = validateNote(raw, s.item.sheet);
        if (checked.ok) s.note = checked.note;
        else {
          s.last = typeof raw === 'string' ? raw : undefined;
          s.lastErrors = checked.errors; // the detailed reasons go back to Claude only
          s.errors.push(...checked.rules.map((r) => `attempt ${attempt}: ${r}`));
        }
      });
    });
    await pool(tasks, concurrency);
  }

  return state.map((s) => {
    if (s.note !== null) return { item: s.item, body: s.note, source: 'claude' as const, errors: s.errors };
    const t = templateNote(s.item.sheet);
    const checked = validateNote(t, s.item.sheet);
    if (!checked.ok) throw new LogSafeError(`template note fails its own checks: ${checked.rules.join(', ')}`);
    return { item: s.item, body: checked.note, source: 'template' as const, errors: s.errors };
  });
}
