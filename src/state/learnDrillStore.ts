import { create } from 'zustand';
import type { DrawShape } from 'chessground/draw';
import { parseUciMove, toKey } from '../chess/moveUtils';
import { BAD_MOVE_NAGS, type LearnChapter, type LearnNode } from '../models/learn';
import { chapterRuns, runStart, type LessonRun } from '../learn/lessonRuns';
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
 */

export type LearnDrillPhase = 'idle' | 'replay' | 'explain' | 'yourMove' | 'opponent' | 'refute' | 'done';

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
}

const LEARNER_ACCEPT_LOSS = 5;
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
  /** Moments completed so far in this chapter (see countChapterMoments). */
  momentsDone: number;
  /** Moments in this chapter, adjusted when the learner takes an accepted alternative. */
  momentsTotal: number;
  /** The chapter's runs (just the main line unless started with `runs`). */
  runs: LessonRun[];
  runIndex: number;
  /** Answer wrong moves on the board (course lessons); else they snap back. */
  refuteMode: boolean;
  start: (chapter: LearnChapter, opts?: { runs?: boolean; refute?: boolean }) => void;
  /** Start the next run of this chapter; false when there is none. */
  nextRun: () => boolean;
  reset: () => void;
  play: (uci: string) => void;
  /** Leave an `explain` beat. */
  next: () => void;
  /** Leave a `refute`: back to the position, to try again. */
  retry: () => void;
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

export const useLearnDrillStore = create<LearnDrillState>((set, get) => {
  /** After a move lands: finish, wait for the user, or schedule the reply. */
  const advance = () => {
    const s = get();
    if (!s.chapter) return;
    const next = childrenAt(s);
    if (next.length === 0) {
      set({ phase: 'done', shapes: [] });
      return;
    }
    if (sideToMove(drillFen(s)) === s.chapter.orientation) {
      set({ phase: 'yourMove', missesHere: 0 });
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
      if (reply.comment) {
        // A beat: show the author's note on the opponent's move and wait.
        set({
          path: [...cur.path, reply],
          shapes: reply.shapes ?? [],
          ...CLEAR_NOTE,
          message: reply.comment,
          messageTs: reply.ts ?? null,
          messageFen: reply.fen,
          phase: 'explain',
        });
        return;
      }
      set({ path: [...cur.path, reply], shapes: [], ...CLEAR_NOTE });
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
    momentsDone: 0,
    momentsTotal: 0,
    runs: [MAIN_RUN],
    runIndex: 0,
    refuteMode: false,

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
        momentsDone: 0,
        momentsTotal: countChapterMoments(chapter, withRuns),
        runs: withRuns ? chapterRuns(chapter) : [MAIN_RUN],
        runIndex: 0,
        refuteMode: opts?.refute ?? false,
      });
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
      });
      const step = () => {
        opponentTimer = setTimeout(() => {
          opponentTimer = null;
          const cur = get();
          if (cur.phase !== 'replay' || cur.runs[cur.runIndex] !== run) return;
          const node = run.path[cur.path.length];
          const path = [...cur.path, node];
          if (path.length < run.path.length) {
            set({ path });
            step();
            return;
          }
          // The sideline itself: read its note, then drill the answer.
          if (node.comment) {
            set({
              path,
              shapes: node.shapes ?? [],
              message: node.comment,
              messageTs: node.ts ?? null,
              messageFen: node.fen,
              phase: 'explain',
            });
            return;
          }
          set({ path });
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
        momentsDone: 0,
        momentsTotal: 0,
        runs: [MAIN_RUN],
        runIndex: 0,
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
      set({
        phase: 'yourMove',
        refutation: null,
        // Always a fresh array: re-sets the board so the wrong move snaps back.
        shapes: [arrow(s.refutation.wrong.uci, 'red'), ...(s.missesHere >= 2 && main ? [arrow(main.uci, 'green')] : [])],
      });
    },

    play: (uci) => {
      const s = get();
      if (s.phase !== 'yourMove') return;
      const options = childrenAt(s);
      const main = options[0];
      const hit = options.find((n) => n.uci === uci);
      const acceptable =
        hit && (hit === main || !(hit.nags ?? []).some((n) => BAD_MOVE_NAGS.has(n)));

      if (hit && acceptable && hit !== main && hit.children.length === 0) {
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
        const ask = before && after;
        const miss = (st: LearnDrillState) => {
          const misses = st.missesHere + 1;
          return {
            missesHere: misses,
            totalMisses: st.totalMisses + 1,
            aside: misses >= 2 && main ? `Try ${main.san}.` : null,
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
          refutation,
          ...(offTree && ask ? {} : miss(s)),
        });
        if (!ask) return;
        void Promise.all([before, after])
          .then(([b, a]) => {
            const cur = get();
            if (cur.refutation !== refutation) return; // retried, or moved on
            const lost = winningChancesLost(b.cp, a.cp);
            if (offTree && lost <= LEARNER_ACCEPT_LOSS) {
              set({
                phase: 'yourMove',
                refutation: null,
                shapes: [],
                aside: 'Good move too, but not the one from the video. Find that one.',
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

      const message = hit.comment ?? null;
      const aside = hit === main ? null : `Also good. The study's main move is ${main.san}.`;
      // An accepted alternative has its own continuation: the moments left change.
      const adjust =
        hit === main || !s.chapter
          ? 0
          : momentsFrom(s.chapter, hit.fen, hit.children) - momentsFrom(s.chapter, main.fen, main.children);
      set({
        path: [...s.path, hit],
        shapes: hit.shapes ?? [],
        message,
        aside,
        refutation: null,
        messageTs: hit.ts ?? null,
        messageFen: hit.fen,
        momentsDone: s.momentsDone + 1,
        momentsTotal: s.momentsTotal + adjust,
      });
      // A note on the learner's move is read before the reply comes in (or
      // before the chapter's done screen, on the last move).
      if (hit.comment) {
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
