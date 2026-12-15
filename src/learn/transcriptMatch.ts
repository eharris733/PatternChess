// Ties a lesson note to what the creator actually says at its [%ts] moment.
// Used by scripts/check-course.ts (and scripts/course-video.ts for clocks):
// a note passes when the transcript around its timestamp names at least one
// of the squares the note names, or (for notes without squares) shares enough
// of its content words. Pure, so it is unit-tested.

export interface TranscriptSegment {
  /** Seconds from the start of the video. */
  start: number;
  end: number;
  text: string;
}

export interface NoteMatch {
  ok: boolean;
  /** Tokens the note names that the transcript window also has. */
  matched: string[];
  /** Tokens the check looked for. */
  wanted: string[];
  /** The transcript around the timestamp, for the review report. */
  excerpt: string;
}

/** "m:ss" | "h:mm:ss" | plain seconds → seconds. */
export function parseClock(s: string): number {
  const t = s.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) throw new Error(`bad time "${s}"`);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const SQUARE = /\b([a-h][1-8])\b/gi;
const PIECE_WORDS: Record<string, string> = { N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const STOP = new Set(
  'about after again against already also always another because before being black better between cannot could doesn every first going great having here into just know later light little looks maybe might move moves much never other piece pieces place play played player playing position really right should since something still taking thing things think those three through today under until where which while white with without would youre your'.split(
    ' ',
  ),
);

/** Lowercase, collapse "e 4" / "e four" → "e4", drop punctuation. */
const RANK_WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8' };

function normalize(text: string): string {
  return text
    .toLowerCase()
    // Captions spell some squares out: "e four" = e4.
    .replace(/\b([a-h])\s+(one|two|three|four|five|six|seven|eight)\b/g, (_m, f: string, r: string) => `${f}${RANK_WORDS[r]}`)
    .replace(/\b([a-h])\s+([1-8])\b/g, '$1$2')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Squares the note names, from prose and SAN alike ("Nxe4", "...d5", "e4"). */
export function noteSquares(note: string): string[] {
  const out = new Set<string>();
  for (const m of note.matchAll(/[KQRBN]?[a-h]?[1-8]?x?([a-h][1-8])(?:=[QRBN])?[+#]?/g)) out.add(m[1].toLowerCase());
  for (const m of note.matchAll(SQUARE)) out.add(m[1].toLowerCase());
  return [...out];
}

function contentWords(text: string): string[] {
  const words = normalize(text)
    .split(' ')
    .filter((w) => w.length >= 5 && !STOP.has(w) && !/^[a-h][1-8]$/.test(w));
  return [...new Set(words)];
}

/** Transcript text between `from` and `to` seconds. */
export function windowText(segs: TranscriptSegment[], from: number, to: number): string {
  return segs
    .filter((s) => s.end >= from && s.start <= to)
    .map((s) => s.text)
    .join(' ');
}

/**
 * Does the transcript within ±`windowS` seconds of `ts` back up `note`?
 * Notes naming squares need one of those squares spoken nearby (pieces add
 * nothing on their own: "knight" is said everywhere). Notes without squares
 * need two of their content words (≥ 5 letters), or one when they have one.
 */
export function matchNote(note: string, ts: number, segs: TranscriptSegment[], windowS = 45): NoteMatch {
  const near = normalize(windowText(segs, ts - windowS, ts + windowS));
  const nearWords = new Set(near.split(' '));
  const excerpt = windowText(segs, ts - 5, ts + 25).replace(/\s+/g, ' ').slice(0, 280);
  const squares = noteSquares(note);
  if (squares.length) {
    const matched = squares.filter((sq) => nearWords.has(sq));
    return { ok: matched.length > 0, matched, wanted: squares, excerpt };
  }
  const words = contentWords(note);
  // Pieces only count when the note has nothing else to go on.
  const pieces = Object.values(PIECE_WORDS).filter((p) => new RegExp(`\\b${p}`, 'i').test(note));
  const wanted = words.length ? words : pieces;
  const matched = wanted.filter((w) => nearWords.has(w) || nearWords.has(`${w}s`) || (w.endsWith('s') && nearWords.has(w.slice(0, -1))));
  const need = Math.min(2, wanted.length);
  return { ok: wanted.length === 0 || matched.length >= need, matched, wanted, excerpt };
}

const FILLER_WORDS = new Set(
  'a an and the to on in at of it its is so now then say says plays play played goes go comes come back again first next takes take took captures capture recaptures check checks castles castle moves move here there this that with white black king queen rook bishop knight pawn pawns piece main most common continuation option other instead also line answer reply replies retreats retreat up down round'.split(
    ' ',
  ),
);

/**
 * A note that only names the move ("Knight to f3.", "...Ke7.", "White castles.").
 * On an opponent move every note is a pause the learner has to click through,
 * so these are dropped rather than shown.
 */
export function isFillerNote(note: string): boolean {
  const words = note
    .replace(/\[%[^\]]*\]/g, ' ')
    .replace(/\b\d+\.+/g, ' ')
    .replace(/\b[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?/g, ' ')
    .replace(/O-O(-O)?/g, ' ')
    .toLowerCase()
    .replace(/[^a-z\s']/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !FILLER_WORDS.has(w));
  return words.length === 0;
}

/**
 * Is `token` (a square like "g7", or a word like "castle") spoken between
 * `from` and `to` seconds? Squares match the transcript's "g 7" spelling too.
 */
export function spokenBetween(segs: TranscriptSegment[], from: number, to: number, token: string): boolean {
  const words = new Set(normalize(windowText(segs, from, to)).split(' '));
  if (words.has(token)) return true;
  // "castles" / "castling" for "castle".
  return [...words].some((w) => w.length > token.length && w.startsWith(token) && !/^[a-h][1-8]$/.test(token));
}

export interface BoardTalkGap {
  /** Seconds: the first and last uncovered transcript line of the stretch. */
  from: number;
  to: number;
  /** Distinct squares the creator names there. */
  squares: string[];
  excerpt: string;
}

export interface BoardTalkOptions {
  /** A lesson moment this many seconds before a line still covers it (the creator keeps talking about the position). */
  lookbackS?: number;
  /** …or this many seconds after it (the note is pinned where the move is played). */
  lookaheadS?: number;
  /** Uncovered lines this close together form one stretch. */
  joinS?: number;
  /** A stretch counts once it names this many distinct squares. */
  minSquares?: number;
}

/**
 * Stretches of the clip where the creator talks through concrete chess (names
 * squares) but the lesson has no moment nearby: a position or line shown in
 * the video that the lesson skipped. `moments` are the [%ts] seconds of the
 * lesson's notes. A stretch the author checked (frames) and found to be no new
 * position is waived with `allow` ranges.
 */
export function uncoveredBoardTalk(
  segs: TranscriptSegment[],
  moments: number[],
  clip: { start: number; end: number | null },
  opts: BoardTalkOptions = {},
  allow: Array<{ from: number; to: number }> = [],
): BoardTalkGap[] {
  const { lookbackS = 60, lookaheadS = 20, joinS = 30, minSquares = 3 } = opts;
  const end = clip.end ?? Infinity;
  const sorted = [...moments].sort((a, b) => a - b);
  const covered = (t: number) => sorted.some((m) => m <= t + lookaheadS && m >= t - lookbackS);
  const waived = (t: number) => allow.some((a) => t >= a.from && t <= a.to);
  const lines = segs
    .filter((s) => s.start >= clip.start && s.start < end)
    .map((s) => ({ seg: s, squares: [...normalize(s.text).matchAll(SQUARE)].map((m) => m[1]) }))
    .filter((l) => l.squares.length > 0 && !covered(l.seg.start) && !waived(l.seg.start));

  const gaps: BoardTalkGap[] = [];
  let group: typeof lines = [];
  const flush = () => {
    if (!group.length) return;
    const squares = [...new Set(group.flatMap((l) => l.squares))];
    if (squares.length >= minSquares) {
      const from = group[0].seg.start;
      const to = group.at(-1)!.seg.start;
      gaps.push({ from, to, squares, excerpt: windowText(segs, from, to + 5).replace(/\s+/g, ' ').slice(0, 280) });
    }
    group = [];
  };
  for (const l of lines) {
    if (group.length && l.seg.start - group.at(-1)!.seg.start > joinS) flush();
    group.push(l);
  }
  flush();
  return gaps;
}

// ---------------------------------------------------------------------------
// Quotes: a lesson note in the creator's own words.
//
// A note with a [%ts] is shown as a quote of the creator, so it has to be one:
// verbatim, or lightly trimmed. `quoteMatch` scores how much of a note is
// lifted straight from the transcript around its moment. Allowed edits cost
// nothing: fillers ("folks", "okay", stutters) and move glue ("to", "takes")
// are dropped on both sides, "…" marks a cut, [bracketed] words are the
// author's insertions and don't count, SAN reads as speech ("Qxg6+" = "queen
// g6"), and a fixed mis-hearing ("fianto" → "fianchetto") matches on its first
// four letters. What's left must sit in runs of ≥ 4 words the creator said.
// ---------------------------------------------------------------------------

export interface QuoteMatch {
  ok: boolean;
  /** Share of the note's words inside a verbatim run (0–1). */
  score: number;
  /** Note words outside every run: the paraphrase, for the review report. */
  unmatched: string[];
  /** Words in [bracketed] insertions. */
  inserted: number;
  /** Words in the note as shown. */
  words: number;
  excerpt: string;
}

export const QUOTE_MIN_SCORE = 0.75;
/** Longer than this reads as a wall of text in the lesson panel (a warning). */
export const QUOTE_MAX_WORDS = 60;
/** More inserted words than this is the author talking, not the creator. */
export const QUOTE_MAX_INSERTED = 8;
const QUOTE_RUN = 4;

/** Dropped on both sides: spoken filler, and move glue SAN doesn't carry. */
const QUOTE_SKIP = new Set(
  'folks guys okay ok um uh yeah right to takes take captures capture check checks indeed please'.split(' '),
);

/** "Qxg6+" → "queen g6", "exd5" → "e d5", "O-O" → "castles", "1...Bxg6" → "bishop g6". */
export function spokenSan(text: string): string {
  return text
    .replace(/\b\d+\s*\.(\.\.)?\s*/g, ' ')
    .replace(/(^|[\s(…."'])\.\.\.(?=[KQRBNa-hO])/g, '$1')
    .replace(/\bO-O-O\b[+#]?/g, ' castles long ')
    .replace(/\bO-O\b[+#]?/g, ' castles ')
    .replace(/\b([KQRBN])([a-h]?[1-8]?)x?([a-h][1-8])(?:=([QRBN]))?[+#]?(?![a-z0-9])/g, (_m, p: string, _d: string, sq: string) =>
      ` ${PIECE_WORDS[p]} ${sq} `,
    )
    .replace(/\b([a-h])x([a-h][1-8])(?:=([QRBN]))?[+#]?(?![a-z0-9])/g, ' $1 $2 ')
    .replace(/\b([a-h][1-8])=([QRBN])[+#]?/g, (_m, sq: string, p: string) => ` ${sq} ${PIECE_WORDS[p]} `)
    .replace(/\b([a-h][1-8])[+#]/g, ' $1 ');
}

function quoteTokens(text: string): string[] {
  const out: string[] = [];
  for (const w of normalize(text).split(' ')) {
    if (!w || QUOTE_SKIP.has(w)) continue;
    if (out.at(-1) === w) continue; // "very very very" / stutters
    out.push(w);
  }
  return out;
}

function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && a.slice(0, 4) === b.slice(0, 4)) return true;
  // "castle" / "castles" / "castling", "piece" / "pieces".
  return a.length >= 4 && b.length >= 4 && (a === `${b}s` || b === `${a}s`);
}

/** Words of a note as the learner reads it ([bracketed] insertions included). */
export function noteWordCount(note: string): number {
  return note
    .replace(/…/g, ' ')
    .split(/\s+/)
    .filter((w) => /[a-z0-9]/i.test(w)).length;
}

/**
 * How much of `note` is the creator's own words, from the transcript between
 * 45 s before `ts` and 90 s after it (a quote can run on past its moment).
 */
export function quoteMatch(note: string, ts: number, segs: TranscriptSegment[], minScore = QUOTE_MIN_SCORE): QuoteMatch {
  const excerpt = windowText(segs, ts - 5, ts + 25).replace(/\s+/g, ' ').slice(0, 280);
  const insertions = [...note.matchAll(/\[([^\]%][^\]]*)\]/g)].map((m) => m[1]);
  const inserted = insertions.reduce((n, s) => n + noteWordCount(s), 0);
  const body = spokenSan(note.replace(/\[[^\]]*\]/g, ' ').replace(/…/g, ' '));
  const mine = quoteTokens(body);
  const theirs = quoteTokens(windowText(segs, ts - 45, ts + 90));
  const covered = new Array<boolean>(mine.length).fill(false);
  const need = Math.min(QUOTE_RUN, mine.length);
  for (let i = 0; i < mine.length; i++) {
    for (let j = 0; j < theirs.length; j++) {
      let len = 0;
      while (i + len < mine.length && j + len < theirs.length && sameWord(mine[i + len], theirs[j + len])) len++;
      if (len >= need && len > 0) for (let k = i; k < i + len; k++) covered[k] = true;
    }
  }
  const hits = covered.filter(Boolean).length;
  const score = mine.length ? hits / mine.length : 1;
  const unmatched = mine.filter((_, k) => !covered[k]);
  return {
    ok: score >= minScore && inserted <= QUOTE_MAX_INSERTED,
    score,
    unmatched,
    inserted,
    words: noteWordCount(note),
    excerpt,
  };
}
