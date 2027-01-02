import { create } from 'zustand';
import type { DrawShape } from 'chessground/draw';
import { parseUciMove, toKey } from '../chess/moveUtils';
import { BAD_MOVE_NAGS, type LearnChapter, type LearnNode } from '../models/learn';
import { chapterDecisions, chapterRuns, runDecisions, runStart, type LessonRun } from '../learn/lessonRuns';
import { describeRefutation, lineFromUci, type LineMove } from '../learn/describeRefutation';
import { winningChancesLost } from '../chess/winningChances';
import { Chess } from 'chess.js';

/**
 * "Drill the line" for a /learn chapter: the user plays the chapter's
 * orientation side from the start position, the opponent auto-plays the main
 * line. Accepted: the main-line move, or any sideline the author didn't mark
 * ? / ?? / ?! (then we note the main move). A wrong move snaps back with a red
 * arrow; the second miss at the same position shows the main move as a hint.
 * A sideline the author left unmarked but gave no continuation is a "good
 * move, find the main one" nudge: retry in place, not counted as a miss.
 *
 * Explanations are beats: the chapter intro, a comment on an opponent move,
 * or a comment on the learner's correct move pause in phase `explain` until
 * `next()` (the Continue button), so the text is read before play goes on.
 * No SR — progress is a localStorage "completed" flag per chapter.
 *
 * With `{ runs: true }` (course lessons) a chapter is drilled as runs
 * (src/learn/lessonRuns.ts): the main line, then every opponent sideline the
 * author wrote — the board replays up to that sideline move (phase `replay`),
 * shows its note, and the learner trains the answer. `nextRun()` moves on.
 *
 * A wrong move is answered on the board (phase `refute`): the move stays, its
 * note shows (the creator's words, or an engine note), and the refutation
 * plays out — the line the author wrote under a ?-move, else the engine's
 * (`setLessonEngine`, mounted by the lesson player; without one the miss just
 * snaps back). A move off the tree the engine rates within 5% of best is a
 * "good move too" nudge, not a miss. `retry()` goes back to the position.
 * `message` is only ever the author's note; app text goes in `aside`.
 *
 * Lesson mode (`refute: true`, the lesson player) differs in a few ways:
 * notes never stop play (2026-12-19): they collect in `notes` (everything said
 * since your last move) and stay beside the board while you find the next one;
 * another good move is accepted, then the author's move is played and the
 * lesson goes on; `start(…, { found })` opens the chapter after that many moves;
 * misses 1–2 go back to the position (`retry()`); after the third miss at the
 * same decision `retry()` gives the answer instead (phase `answer`: a green
 * arrow, then the move plays with its note, logged as missed). `hint()` marks
 * the piece, then the move, and either counts the decision as missed; an authored sideline the
 * author left unmarked is "good too" (shown, then the main move plays; never a
 * miss); app copy is the structured `feedback` (the component
 * words it). Every learner decision is logged (`decisionLog`: To do / Missed /
 * Correct), `replayMissed()` drills just the missed ones again (no SR), and
 * `revealed` is the move-tree spoiler guard: a node shows once it was played,
 * and a learner move's alternatives once the move itself was found.
 */

export type LearnDrillPhase = 'idle' | 'replay' | 'explain' | 'yourMove' | 'opponent' | 'refute' | 'answer' | 'done';

/** Engine for refuting off-tree moves: score (side to move, mate = ±(10000 − n)) and PV. */
export interface LessonEngine {
  analyse: (fen: string) => Promise<{ cp: number; pv: string[] }>;
}

let lessonEngine: LessonEngine | null = null;
const evalCache = new Map<string, Promise<{ cp: number; pv: string[] }>>();

/** Install (or clear) the engine the drill asks about wrong moves. */
export function setLessonEngine(engine: LessonEngine | null): void {
  lessonEngine = engine;
  evalCache.clear();
}

/** Engine view of `fen`, cached; terminal positions are scored without a search. */
function analyse(fen: string): Promise<{ cp: number; pv: string[] }> | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return Promise.resolve({ cp: -10000, pv: [] });
  if (c.isDraw()) return Promise.resolve({ cp: 0, pv: [] });
  if (!lessonEngine) return null;
  let p = evalCache.get(fen);
  if (!p) {
    p = lessonEngine.analyse(fen);
    evalCache.set(fen, p);
    p.catch(() => evalCache.delete(fen));
  }
  return p;
}

/**
 * Moves to mate from the position before a move, given the engine score after
 * it (side to move = the side getting mated): mate in N maps to ±(10000 − N),
 * so a mated side to move at −(10000 − k) was mated in k + 1. Null when it's no mate.
 */
export function mateInAfter(cpAfter: number): number | null {
  if (cpAfter > -MATE_SCORE_MIN) return null;
  return 10000 + cpAfter + 1;
}
const MATE_SCORE_MIN = 9000;

/** A legal move off the tree that mates at once, as a node of its own (else null). */
function unwrittenMate(fen: string, uci: string, besideId: string): LearnNode | null {
  const move = lineFromUci(fen, [uci])[0];
  if (!move) return null;
  try {
    if (!new Chess(move.fen).isCheckmate()) return null;
  } catch {
    return null;
  }
  return { id: `${besideId}~${uci}`, san: move.san, uci: move.uci, fen: move.fen, children: [] };
}

/** The engine on the lesson's move, when an off-tree move gets an engine check. */
function offTreeMain(
  hit: LearnNode | undefined,
  main: LearnNode | undefined,
  before: Promise<{ cp: number; pv: string[] }> | null,
): Promise<{ cp: number; pv: string[] }> | null {
  if (hit || !main || !before) return null;
  return analyse(main.fen);
}

/** A wrong move answered on the board. */
export interface Refutation {
  /** Position the learner moved from. */
  fromFen: string;
  wrong: LineMove;
  /** The reply line after the wrong move (empty while the engine looks). */
  moves: LineMove[];
  /** The line is the engine's, not the author's. */
  fromEngine: boolean;
  /** One plain sentence from the line ("Black wins the queen."). */
  engineText: string | null;
  pending: boolean;
  /** Lesson mode: the move was good after all (a nudge, not a miss); nothing to refute. */
  good?: boolean;
}

/** Lesson-mode app copy, worded by the lesson player. */
export type LessonFeedback =
  /** `last`: the third miss here, so the answer comes next (no "Try again"). */
  | { kind: 'wrong'; last?: boolean }
  | { kind: 'covered'; san: string; last?: boolean }
  /** Another good move: `main` is the author's, played next. `mateIn`: it mates as fast as the author's move, in this many. */
  | { kind: 'good'; san: string; main: string; mateIn?: number }
  | { kind: 'hint'; level: 1 | 2 }
  /** Lesson mode, after the third miss: the move, shown and then played. */
  | { kind: 'answer'; san: string };

/** Something the author said, kept beside the board until your next move. */
export interface LessonNote {
  text: string;
  ts: number | null;
  /** The position it's about, for move lines quoted in it. */
  fen: string;
}

export type DecisionResult = 'ok' | 'miss';

/** One learner decision of a chapter, as first met. */
export interface DecisionLogEntry {
  /** Moves from the chapter start to the decision's position. */
  path: LearnNode[];
  result: DecisionResult;
}

/** "Replay the N you missed": just those decisions, one after another. */
export interface MissedReplay {
  queue: LearnNode[][];
  /** Results so far, in queue order. */
  log: DecisionResult[];
}

/**
 * The chapter's (or the replay's) To do / Missed / Correct counts. The
 * decision at hand counts as Missed as soon as it is (a wrong move or a hint).
 */
export function decisionCounts(
  s: Pick<LearnDrillState, 'decisionLog' | 'decisionsTotal' | 'review' | 'currentMissed'>,
): {
  todo: number;
  missed: number;
  correct: number;
} {
  const results = s.review ? s.review.log : s.decisionLog.map((d) => d.result);
  const total = s.review ? s.review.queue.length : Math.max(s.decisionsTotal, results.length);
  const logged = results.filter((r) => r === 'miss').length;
  const now = s.currentMissed && results.length < total ? 1 : 0;
  return { todo: Math.max(0, total - results.length - now), missed: logged + now, correct: results.length - logged };
}

/** Decisions to replay: the misses of the last pass (the replay's own, once one ran). */
export function missedToReplay(s: Pick<LearnDrillState, 'decisionLog' | 'review'>): LearnNode[][] {
  if (s.review) return s.review.queue.filter((_, i) => s.review!.log[i] === 'miss');
  return s.decisionLog.filter((d) => d.result === 'miss').map((d) => d.path);
}

const LEARNER_ACCEPT_LOSS = 5;
/** Lesson mode: misses at one decision before the drill gives the answer. */
export const LESSON_MISSES_BEFORE_ANSWER = 3;
/** How long the answer's arrow shows before the move plays. */
const ANSWER_SHOW_MS = 1200;
/** Longest authored refutation shown; the engine's stops sooner, near the point. */
const REFUTATION_PLIES = 6;
const ENGINE_REFUTATION_PLIES = 4;

/**
 * Interactive moments along a chapter's main line: the intro, every learner
 * move, and every commented opponent move. `momentsDone` counts the same way.
 */
export function countMoments(chapter: LearnChapter): number {
  return (chapter.intro ? 1 : 0) + momentsFrom(chapter, chapter.startFen, chapter.moves);
}

/** Moments left along the main line from a position (its moves `nodes`). */
function momentsFrom(chapter: LearnChapter, fen: string, nodes: LearnNode[]): number {
  let n = 0;
  while (nodes.length > 0) {
    const main = nodes[0];
    if (sideToMove(fen) === chapter.orientation || main.comment) n++;
    fen = main.fen;
    nodes = main.children;
  }
  return n;
}

/** Moments in one run: the main line counts like `countMoments`; a sideline run adds its note. */
export function countRunMoments(chapter: LearnChapter, run: LessonRun): number {
  if (run.path.length === 0) return countMoments(chapter);
  const branch = run.path.at(-1)!;
  const { fen, nodes } = runStart(chapter, run);
  return (branch.comment ? 1 : 0) + momentsFrom(chapter, fen, nodes);
}

/** Moments in a chapter: every run when drilled with runs, else the main line. */
export function countChapterMoments(chapter: LearnChapter, withRuns = false): number {
  if (!withRuns) return countMoments(chapter);
  return chapterRuns(chapter).reduce((n, r) => n + countRunMoments(chapter, r), 0);
}

const OPPONENT_DELAY_MS = 450;
const REPLAY_STEP_MS = 380;
/** Pause on a found move before the next missed decision comes up. */
const REVIEW_STEP_MS = 650;

/** Hint shapes for the decision at hand: the piece, then the move. */
function hintShapes(uci: string, level: number): DrawShape[] {
  if (level <= 0) return [];
  const m = parseUciMove(uci);
  return level === 1 ? [{ orig: toKey(m.from), brush: 'yellow' }] : [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'yellow' }];
}

/** Every node of a subtree, skipping (with their subtrees) the ids in `skip`. */
function subtreeIds(nodes: LearnNode[], skip: ReadonlySet<string>, out: Set<string>): void {
  for (const n of nodes) {
    if (skip.has(n.id)) continue;
    out.add(n.id);
    subtreeIds(n.children, skip, out);
  }
}

function arrow(uci: string, brush: string): DrawShape {
  const m = parseUciMove(uci);
  return { orig: toKey(m.from), dest: toKey(m.to), brush };
}

function sideToMove(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

interface LearnDrillState {
  chapter: LearnChapter | null;
  /** Moves played so far along the tree. */
  path: LearnNode[];
  phase: LearnDrillPhase;
  missesHere: number;
  totalMisses: number;
  shapes: DrawShape[];
  /** The author's note (a creator quote when `messageTs` is set). */
  message: string | null;
  /** App text shown apart from the note ("Also good…", "Try Rd1."). */
  aside: string | null;
  refutation: Refutation | null;
  /** Source-video timestamp (seconds) of the moment `message` explains. */
  messageTs: number | null;
  /** Position `message` is about (after the commented move), for move lines quoted in it. */
  messageFen: string | null;
  /** Lesson mode: what the author said since your last move. */
  notes: LessonNote[];
  /** Lesson mode: notes that name the move to find, shown in full once it's played. */
  held: LessonNote[];
  /** Moments completed so far in this chapter (see countChapterMoments). */
  momentsDone: number;
  /** Moments in this chapter, adjusted when the learner takes an accepted alternative. */
  momentsTotal: number;
  /** The chapter's runs (just the main line unless started with `runs`). */
  runs: LessonRun[];
  runIndex: number;
  /** Answer wrong moves on the board (course lessons); else they snap back. Lesson mode. */
  refuteMode: boolean;
  /** Lesson mode: app copy for the decision at hand (null: just the task). */
  feedback: LessonFeedback | null;
  /** Lesson mode: 0 none, 1 the piece is marked, 2 the move is marked. */
  hintLevel: number;
  /** The decision at hand already counts as missed (a wrong move or a hint). */
  currentMissed: boolean;
  /** Learner decisions in the chapter (every run, main moves). */
  decisionsTotal: number;
  decisionLog: DecisionLogEntry[];
  /** Set while (and after) replaying the missed decisions. */
  review: MissedReplay | null;
  /** Node ids the move tree may show (lesson mode's spoiler guard). */
  revealed: ReadonlySet<string>;
  start: (chapter: LearnChapter, opts?: { runs?: boolean; refute?: boolean; found?: number }) => void;
  /** Start the next run of this chapter; false when there is none. */
  nextRun: () => boolean;
  reset: () => void;
  play: (uci: string) => void;
  /** Leave an `explain` beat. */
  next: () => void;
  /** Leave a `refute`: back to the position, to try again (lesson mode, after the third miss: the answer). */
  retry: () => void;
  /** Lesson mode: mark the piece to move, then the move; the decision counts as missed. */
  hint: () => void;
  /** Lesson mode, chapter done: drill just the missed decisions; false when there are none. */
  replayMissed: () => boolean;
}

let opponentTimer: ReturnType<typeof setTimeout> | null = null;
const MAIN_RUN: LessonRun = { path: [] };

function clearTimer() {
  if (opponentTimer) clearTimeout(opponentTimer);
  opponentTimer = null;
}

export function drillFen(s: Pick<LearnDrillState, 'chapter' | 'path'>): string {
  return s.path.at(-1)?.fen ?? s.chapter?.startFen ?? '';
}

function childrenAt(s: Pick<LearnDrillState, 'chapter' | 'path'>): LearnNode[] {
  return s.path.at(-1)?.children ?? s.chapter?.moves ?? [];
}

/** The author's line under a node: its main continuation, as line moves. */
function authoredLine(nodes: LearnNode[], max = REFUTATION_PLIES): LineMove[] {
  const out: LineMove[] = [];
  while (nodes.length > 0 && out.length < max) {
    const n = nodes[0];
    out.push({ san: n.san, uci: n.uci, fen: n.fen });
    nodes = n.children;
  }
  return out;
}

const CLEAR_NOTE = { message: null, aside: null, refutation: null, messageTs: null, messageFen: null } as const;
const CLEAR_DECISION = { feedback: null, hintLevel: 0, currentMissed: false } as const;

function noteOf(n: Pick<LearnNode, 'comment' | 'ts' | 'fen'>): LessonNote[] {
  return n.comment ? [{ text: n.comment, ts: n.ts ?? null, fen: n.fen }] : [];
}

/**
 * Where a chapter stands after `found` learner decisions (main moves, run by
 * run): the place a lesson left halfway opens at. Null once nothing is left.
 */
export function placeAfter(
  chapter: LearnChapter,
  runs: readonly LessonRun[],
  found: number,
): { runIndex: number; path: LearnNode[]; log: DecisionLogEntry[]; notes: LessonNote[] } | null {
  const log: DecisionLogEntry[] = [];
  let left = found;
  for (let i = 0; i < runs.length; i++) {
    const path = [...runs[i].path];
    let notes: LessonNote[] = path.length ? noteOf(path[path.length - 1]) : [];
    let { fen, nodes } = runStart(chapter, runs[i]);
    while (nodes.length > 0) {
      const main = nodes[0];
      if (sideToMove(fen) === chapter.orientation) {
        if (left === 0) return { runIndex: i, path, log, notes };
        left--;
        log.push({ path: [...path], result: 'ok' });
        notes = [];
      }
      notes = [...notes, ...noteOf(main)];
      path.push(main);
      fen = main.fen;
      nodes = main.children;
    }
  }
  return null;
}

/** SAN without the marks people leave out when they write ("Nxe5+" and "Ne5"). */
const bareSan = (s: string) => s.replace(/[+#x=[\]]/g, '');

/** True when `text` names the move `san`. */
function namesMove(text: string, san: string): boolean {
  const move = bareSan(san).replace(/[-]/g, '\\-');
  return new RegExp(`(^|[^A-Za-z0-9])${move}(?![A-Za-z0-9])`).test(bareSan(text));
}

/** `text` without the sentences that name `san` ('' when nothing is left). */
export function withoutMove(text: string, san: string): string {
  if (!namesMove(text, san)) return text;
  return text
    .split(/(?<=[.!?…])\s+/)
    .filter((sentence) => !namesMove(sentence, san))
    .join(' ');
}

function withIds(set: ReadonlySet<string>, nodes: LearnNode[]): ReadonlySet<string> {
  if (nodes.every((n) => set.has(n.id))) return set;
  const out = new Set(set);
  for (const n of nodes) out.add(n.id);
  return out;
}

/** Run-branch node ids of the runs not started yet: their lines stay hidden until then. */
function futureRunBranches(runs: LessonRun[], runIndex: number): Set<string> {
  const out = new Set<string>();
  runs.slice(runIndex + 1).forEach((r) => {
    const b = r.path.at(-1);
    if (b) out.add(b.id);
  });
  return out;
}

function allIds(chapter: LearnChapter): ReadonlySet<string> {
  const out = new Set<string>();
  subtreeIds(chapter.moves, new Set(), out);
  return out;
}

export const useLearnDrillStore = create<LearnDrillState>((set, get) => {
  /** After a move lands: finish, wait for the user, or schedule the reply. */
  const advance = () => {
    const s = get();
    if (!s.chapter) return;
    const next = childrenAt(s);
    if (next.length === 0) {
      const last = s.runIndex + 1 >= s.runs.length;
      set({ phase: 'done', shapes: [], ...(s.refuteMode && last ? { revealed: allIds(s.chapter) } : {}) });
      return;
    }
    if (sideToMove(drillFen(s)) === s.chapter.orientation) {
      set({ phase: 'yourMove', missesHere: 0, ...CLEAR_DECISION });
      // Lesson mode never gives the move away: a sentence that names it waits
      // until it's been found (or shown after the third miss).
      if (s.refuteMode) {
        const held = s.notes.filter((n) => namesMove(n.text, next[0].san));
        const notes = s.notes.map((n) => ({ ...n, text: withoutMove(n.text, next[0].san) })).filter((n) => n.text);
        set(held.length > 0 ? { notes, held } : { held: [] });
      }
      // Warm the engine on the position, so a wrong move is answered quickly.
      void analyse(drillFen(s))?.catch(() => {});
      return;
    }
    set({ phase: 'opponent' });
    clearTimer();
    opponentTimer = setTimeout(() => {
      opponentTimer = null;
      const cur = get();
      if (cur.phase !== 'opponent') return;
      const reply = childrenAt(cur)[0];
      if (cur.refuteMode) {
        set({
          path: [...cur.path, reply],
          revealed: withIds(cur.revealed, [reply]),
          shapes: reply.shapes ?? [],
          ...CLEAR_NOTE,
          notes: [...cur.notes, ...noteOf(reply)],
          momentsDone: cur.momentsDone + (reply.comment ? 1 : 0),
        });
        advance();
        return;
      }
      if (reply.comment) {
        // A beat: show the author's note on the opponent's move and wait.
        set({
          path: [...cur.path, reply],
          revealed: withIds(cur.revealed, [reply]),
          shapes: reply.shapes ?? [],
          ...CLEAR_NOTE,
          message: reply.comment,
          messageTs: reply.ts ?? null,
          messageFen: reply.fen,
          phase: 'explain',
        });
        return;
      }
      set({ path: [...cur.path, reply], revealed: withIds(cur.revealed, [reply]), shapes: [], ...CLEAR_NOTE });
      advance();
    }, OPPONENT_DELAY_MS);
  };

  return {
    chapter: null,
    path: [],
    phase: 'idle',
    missesHere: 0,
    totalMisses: 0,
    shapes: [],
    ...CLEAR_NOTE,
    notes: [],
    held: [],
    momentsDone: 0,
    momentsTotal: 0,
    runs: [MAIN_RUN],
    runIndex: 0,
    refuteMode: false,
    ...CLEAR_DECISION,
    decisionsTotal: 0,
    decisionLog: [],
    review: null,
    revealed: new Set<string>(),

    start: (chapter, opts) => {
      clearTimer();
      const withRuns = opts?.runs ?? false;
      set({
        chapter,
        path: [],
        phase: 'idle',
        missesHere: 0,
        totalMisses: 0,
        shapes: [],
        ...CLEAR_NOTE,
        notes: [],
        held: [],
        momentsDone: 0,
        momentsTotal: countChapterMoments(chapter, withRuns),
        runs: withRuns ? chapterRuns(chapter) : [MAIN_RUN],
        runIndex: 0,
        refuteMode: opts?.refute ?? false,
        ...CLEAR_DECISION,
        decisionsTotal: withRuns ? chapterDecisions(chapter) : runDecisions(chapter, MAIN_RUN),
        decisionLog: [],
        review: null,
        revealed: new Set<string>(),
      });
      if (opts?.refute) {
        const at = opts.found ? placeAfter(chapter, get().runs, opts.found) : null;
        if (at) {
          const played = new Set(at.path.map((n) => n.id));
          for (const d of at.log) for (const n of d.path) played.add(n.id);
          // A lesson left halfway never reopens to an empty panel (audit 4.5): with no
          // note since the last decision, show the last one on the way there, else the intro.
          const lastNote = [...at.path].reverse().find((n) => n.comment);
          const notes = at.notes.length
            ? at.notes
            : lastNote
              ? noteOf(lastNote)
              : chapter.intro
                ? [{ text: chapter.intro, ts: chapter.introTs ?? null, fen: chapter.startFen }]
                : [];
          set({ path: at.path, runIndex: at.runIndex, decisionLog: at.log, notes, revealed: played });
        } else if (chapter.intro) {
          set({
            notes: [{ text: chapter.intro, ts: chapter.introTs ?? null, fen: chapter.startFen }],
            shapes: chapter.introShapes ?? [],
            momentsDone: 1,
          });
        }
        advance();
        return;
      }
      if (chapter.intro) {
        set({
          phase: 'explain',
          message: chapter.intro,
          messageTs: chapter.introTs ?? null,
          messageFen: chapter.startFen,
          shapes: chapter.introShapes ?? [],
        });
        return;
      }
      advance();
    },

    nextRun: () => {
      const s = get();
      const run = s.runs[s.runIndex + 1];
      if (!s.chapter || !run) return false;
      clearTimer();
      // Replay up to the move before the sideline, then step in the rest.
      set({
        runIndex: s.runIndex + 1,
        path: [],
        phase: 'replay',
        missesHere: 0,
        shapes: [],
        ...CLEAR_NOTE,
        notes: [],
        held: [],
        ...CLEAR_DECISION,
      });
      const step = () => {
        opponentTimer = setTimeout(() => {
          opponentTimer = null;
          const cur = get();
          if (cur.phase !== 'replay' || cur.runs[cur.runIndex] !== run) return;
          const node = run.path[cur.path.length];
          const path = [...cur.path, node];
          const revealed = withIds(cur.revealed, [node]);
          if (path.length < run.path.length) {
            set({ path, revealed });
            step();
            return;
          }
          // The sideline itself: its note, then drill the answer.
          if (cur.refuteMode) {
            set({
              path,
              revealed,
              shapes: node.shapes ?? [],
              notes: noteOf(node),
              momentsDone: cur.momentsDone + (node.comment ? 1 : 0),
            });
            advance();
            return;
          }
          if (node.comment) {
            set({
              path,
              revealed,
              shapes: node.shapes ?? [],
              message: node.comment,
              messageTs: node.ts ?? null,
              messageFen: node.fen,
              phase: 'explain',
            });
            return;
          }
          set({ path, revealed });
          advance();
        }, REPLAY_STEP_MS);
      };
      step();
      return true;
    },

    reset: () => {
      clearTimer();
      set({
        chapter: null,
        path: [],
        phase: 'idle',
        shapes: [],
        ...CLEAR_NOTE,
        notes: [],
        held: [],
        momentsDone: 0,
        momentsTotal: 0,
        runs: [MAIN_RUN],
        runIndex: 0,
        ...CLEAR_DECISION,
        decisionsTotal: 0,
        decisionLog: [],
        review: null,
        revealed: new Set<string>(),
      });
    },

    next: () => {
      const s = get();
      if (s.phase !== 'explain') return;
      // Intro and opponent beats are moments of their own; the note after
      // the learner's move was already counted with the move.
      const last = s.path.at(-1);
      const learnerNote = last != null && sideToMove(drillFen(s)) !== s.chapter?.orientation;
      set({ momentsDone: s.momentsDone + (learnerNote ? 0 : 1) });
      advance();
    },

    retry: () => {
      const s = get();
      if (s.phase !== 'refute' || !s.refutation) return;
      const main = childrenAt(s)[0];
      if (s.refuteMode && main && s.refutation.good) {
        // Good too: the author's move is played, and the lesson goes on.
        set({ phase: 'yourMove', refutation: null, feedback: null });
        get().play(main.uci);
        return;
      }
      if (s.refuteMode && main && s.missesHere >= LESSON_MISSES_BEFORE_ANSWER) {
        // The third miss: show the move, then play it (it counts as missed).
        set({
          phase: 'answer',
          ...CLEAR_NOTE,
          feedback: { kind: 'answer', san: main.san },
          shapes: [arrow(main.uci, 'green')],
        });
        clearTimer();
        opponentTimer = setTimeout(() => {
          opponentTimer = null;
          if (get().phase !== 'answer') return;
          set({ phase: 'yourMove' });
          get().play(main.uci);
        }, ANSWER_SHOW_MS);
        return;
      }
      set({
        phase: 'yourMove',
        refutation: null,
        // Always a fresh array: re-sets the board so the wrong move snaps back.
        // Lesson mode never shows the answer by itself: only a hint marks it.
        shapes: s.refuteMode
          ? hintShapes(main?.uci ?? '', s.hintLevel)
          : [arrow(s.refutation.wrong.uci, 'red'), ...(s.missesHere >= 2 && main ? [arrow(main.uci, 'green')] : [])],
      });
    },

    hint: () => {
      const s = get();
      if (s.phase !== 'yourMove' || !s.refuteMode) return;
      const main = childrenAt(s)[0];
      if (!main) return;
      const level = Math.min(2, s.hintLevel + 1) as 1 | 2;
      set({
        hintLevel: level,
        currentMissed: true,
        feedback: { kind: 'hint', level },
        shapes: hintShapes(main.uci, level),
        ...CLEAR_NOTE,
      });
    },

    replayMissed: () => {
      const s = get();
      if (!s.chapter || s.phase !== 'done') return false;
      const queue = missedToReplay(s);
      if (queue.length === 0) return false;
      clearTimer();
      set({
        review: { queue, log: [] },
        notes: [],
        held: [],
        path: queue[0],
        phase: 'yourMove',
        missesHere: 0,
        shapes: [],
        ...CLEAR_NOTE,
        ...CLEAR_DECISION,
      });
      return true;
    },

    play: (uci) => {
      const s = get();
      if (s.phase !== 'yourMove') return;
      const options = childrenAt(s);
      const main = options[0];
      const written = options.find((n) => n.uci === uci);
      // Lesson mode: a mate the lesson didn't write down is the learner's own
      // move. It stays on the board and ends the line (2026-12-20).
      const ownMate = !written && s.refuteMode && main ? unwrittenMate(drillFen(s), uci, main.id) : null;
      const hit = written ?? ownMate ?? undefined;
      const acceptable =
        hit && (hit === main || !(hit.nags ?? []).some((n) => BAD_MOVE_NAGS.has(n)));

      if (s.refuteMode && hit && acceptable && hit !== main && hit !== ownMate) {
        // Lesson mode: the creator's other good move. Show it, then play the main one.
        set({
          phase: 'refute',
          shapes: [],
          message: hit.comment ?? null,
          messageTs: hit.ts ?? null,
          messageFen: hit.fen,
          aside: null,
          feedback: { kind: 'good', san: hit.san, main: main.san },
          refutation: {
            fromFen: drillFen(s),
            wrong: { san: hit.san, uci: hit.uci, fen: hit.fen },
            moves: [],
            fromEngine: false,
            engineText: null,
            pending: false,
            good: true,
          },
        });
        return;
      }

      if (hit && acceptable && hit !== main && hit !== ownMate && hit.children.length === 0) {
        // Sound, but the author only commented on it: find the main move.
        set({
          shapes: [],
          message: hit.comment ?? null,
          aside: 'Good move. Now find the main move.',
          messageTs: hit.ts ?? null,
          messageFen: hit.fen,
        });
        return;
      }

      if ((!hit || !acceptable) && !s.refuteMode) {
        const misses = s.missesHere + 1;
        set({
          missesHere: misses,
          totalMisses: s.totalMisses + 1,
          // Always a fresh array: re-sets the board so the wrong move snaps back.
          shapes: [arrow(uci, 'red'), ...(misses >= 2 && main ? [arrow(main.uci, 'green')] : [])],
          message: hit?.comment ?? null,
          aside: misses >= 2 && main ? `Try ${main.san}.` : hit?.comment ? null : 'Not the move the study recommends. Try again.',
          messageTs: hit?.ts ?? null,
          messageFen: hit?.fen ?? null,
        });
        return;
      }

      if (!hit || !acceptable) {
        const fromFen = drillFen(s);
        const wrong: LineMove | undefined = hit ? { san: hit.san, uci: hit.uci, fen: hit.fen } : lineFromUci(fromFen, [uci])[0];
        if (!wrong) return;
        // A move the author marked is a miss at once; a move off the tree only
        // once the engine says it's bad (it may be a good move nobody wrote down).
        const offTree = !hit;
        const authored = hit ? authoredLine(hit.children) : [];
        const before = authored.length ? null : analyse(fromFen);
        const after = authored.length ? null : analyse(wrong.fen);
        // The lesson's move, to compare mates against (cached, usually warm).
        const mainAfter = offTreeMain(hit, main, before);
        const ask = before && after;
        const miss = (st: LearnDrillState) => {
          const misses = st.missesHere + 1;
          const last = misses >= LESSON_MISSES_BEFORE_ANSWER ? { last: true } : {};
          return {
            missesHere: misses,
            totalMisses: st.totalMisses + 1,
            currentMissed: true,
            feedback: (hit ? { kind: 'covered', san: hit.san, ...last } : { kind: 'wrong', ...last }) as LessonFeedback,
            aside: null,
          };
        };
        const refutation: Refutation = {
          fromFen,
          wrong,
          moves: authored,
          fromEngine: false,
          engineText: authored.length ? describeRefutation({ fenBefore: fromFen, wrong, line: authored }) : null,
          pending: Boolean(ask),
        };
        set({
          phase: 'refute',
          shapes: [],
          message: hit?.comment ?? null,
          messageTs: hit?.ts ?? null,
          messageFen: hit?.fen ?? null,
          aside: null,
          feedback: null,
          refutation,
          ...(offTree && ask ? {} : miss(s)),
        });
        if (!ask) return;
        void Promise.all([before, after])
          .then(async ([b, a]) => {
            const cur = get();
            if (cur.refutation !== refutation) return; // retried, or moved on
            const lost = winningChancesLost(b.cp, a.cp);
            if (offTree && lost <= LEARNER_ACCEPT_LOSS) {
              // Good too: show it, then the author's move (the player calls `retry`).
              // A mate as fast as the lesson's says so.
              const m = mainAfter ? await mainAfter.catch(() => null) : null;
              const mineIn = mateInAfter(a.cp);
              const theirsIn = m ? mateInAfter(m.cp) : null;
              const mateIn = mineIn !== null && theirsIn !== null && mineIn <= theirsIn ? mineIn : undefined;
              if (get().refutation !== refutation) return;
              set({
                refutation: { ...refutation, pending: false, good: true },
                feedback: { kind: 'good', san: wrong.san, main: main?.san ?? wrong.san, ...(mateIn ? { mateIn } : {}) },
              });
              return;
            }
            const line = lineFromUci(wrong.fen, a.pv.slice(0, ENGINE_REFUTATION_PLIES));
            set({
              refutation: {
                ...refutation,
                moves: line,
                fromEngine: true,
                pending: false,
                engineText: describeRefutation({ fenBefore: fromFen, wrong, line, evalBefore: b.cp, evalAfter: a.cp }),
              },
              ...(offTree ? miss(cur) : {}),
            });
          })
          .catch(() => {
            const cur = get();
            if (cur.refutation !== refutation) return;
            set({ refutation: { ...refutation, pending: false }, ...(offTree ? miss(cur) : {}) });
          });
        return;
      }

      if (s.refuteMode) {
        const result: DecisionResult = s.currentMissed ? 'miss' : 'ok';
        // Found: the creator's other lines here show in the tree from now on
        // (sidelines that are runs still to come stay hidden until their run).
        const ids = new Set(s.revealed);
        ids.add(hit.id);
        subtreeIds(
          options.filter((n) => n !== hit),
          futureRunBranches(s.runs, s.runIndex),
          ids,
        );
        if (s.review) {
          const log = [...s.review.log, result];
          const review = { ...s.review, log };
          set({ path: [...s.path, hit], shapes: [], revealed: ids, review, phase: 'replay', ...CLEAR_NOTE, ...CLEAR_DECISION });
          clearTimer();
          opponentTimer = setTimeout(() => {
            opponentTimer = null;
            const cur = get();
            if (cur.review !== review) return;
            const nextPath = review.queue[log.length];
            if (!nextPath) {
              set({ phase: 'done', shapes: [] });
              return;
            }
            set({ path: nextPath, phase: 'yourMove', missesHere: 0, shapes: [], ...CLEAR_NOTE, ...CLEAR_DECISION });
          }, REVIEW_STEP_MS);
          return;
        }
        set({
          decisionLog: [...s.decisionLog, { path: s.path, result }],
          revealed: ids,
          ...CLEAR_DECISION,
        });
      }

      const message = hit.comment ?? null;
      const aside = hit === main || hit === ownMate ? null : `Also good. The study's main move is ${main.san}.`;
      // An accepted alternative has its own continuation: the moments left change.
      const adjust =
        hit === main || !s.chapter
          ? 0
          : momentsFrom(s.chapter, hit.fen, hit.children) - momentsFrom(s.chapter, main.fen, main.children);
      set({
        path: [...s.path, hit],
        revealed: withIds(get().revealed, [hit]),
        shapes: hit.shapes ?? [],
        message,
        aside,
        refutation: null,
        messageTs: hit.ts ?? null,
        messageFen: hit.fen,
        notes: [...s.held, ...noteOf(hit)],
        held: [],
        momentsDone: s.momentsDone + 1,
        momentsTotal: s.momentsTotal + adjust,
      });
      // A note on the learner's move is read before the reply comes in (or
      // before the chapter's done screen, on the last move).
      if (hit.comment && !s.refuteMode) {
        set({ phase: 'explain' });
        return;
      }
      advance();
    },
  };
});

const DONE_KEY = (slug: string) => `pc.learn.done.${slug}`;

export function completedChapters(slug: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DONE_KEY(slug)) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function markChapterCompleted(slug: string, chapterId: string): void {
  try {
    const done = completedChapters(slug);
    done.add(chapterId);
    localStorage.setItem(DONE_KEY(slug), JSON.stringify([...done]));
  } catch {
    /* storage unavailable — progress is a convenience only */
  }
}
