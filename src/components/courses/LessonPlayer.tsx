import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { BoardPanel } from '../BoardPanel';
import { MoveTree } from '../learn/MoveTree';
import { ChevronIcon } from '../icons/ChevronIcon';
import { CheckIcon } from '../icons/CheckIcon';
import { VideoIcon } from '../icons/VideoIcon';
import { parseUciMove } from '../../chess/moveUtils';
import type { LearnChapter, LearnNode, LearnStudy } from '../../models/learn';
import { splitCommentLines, type CommentLine } from '../../learn/commentLines';
import { chapterDecisions } from '../../learn/lessonRuns';
import {
  decisionCounts,
  drillFen,
  missedToReplay,
  setLessonEngine,
  useLearnDrillStore,
  type LessonFeedback,
} from '../../state/learnDrillStore';
import { stockfishLessonEngine } from '../../learn/lessonEngine';
import { useDrillFeedbackPrefs } from '../../hooks/useDrillFeedbackPrefs';
import { useYouTubePlayer, youtubeIdFromUrl, type YouTubePlayer } from '../youtube/YouTubeEmbed';
import { useT, type Translator } from '../../i18n/useT';
import { LessonVideo, clock } from './LessonVideo';

function uciPair(uci: string): [string, string] {
  const m = parseUciMove(uci);
  return [m.from, m.to];
}

const STANDARD_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LEAD_IN_MS = 380;
const LINE_STEP_MS = 650;
/** A wrong move's refutation plays quickly. */
const REFUTE_STEP_MS = 420;
/** How long a wrong (or good-too) move stays before the position resets by itself. */
const RESET_AFTER_MS = 1100;
/** After a refutation line has played out. */
const RESET_AFTER_LINE_MS = 1300;

/** "1.e4 c5 2.Nf3" — moves numbered from `fen`'s move counter and side to move. */
function numbered(fen: string, sans: string[]): string {
  const [, side, , , , full] = fen.split(' ');
  let move = Number(full) || 1;
  let black = side === 'b';
  return sans
    .map((san, i) => {
      const prefix = !black ? `${move}.` : i === 0 ? `${move}...` : '';
      if (black) move++;
      black = !black;
      return `${prefix}${san}`;
    })
    .join(' ');
}

/** "6.Nb5" / "6...Nd5": one move with its number, from the position after it. */
function moveLabel(fenAfter: string, san: string): string {
  const [, stm, , , , full] = fenAfter.split(' ');
  const n = Number(full) || 1;
  return stm === 'b' ? `${n}.${san}` : `${n - 1}...${san}`;
}

/** A move line on the board: one quoted in a note, or a wrong move's refutation. */
interface LinePreview {
  line: CommentLine;
  ply: number;
  /** Steps on by itself (false: holds at `ply`). */
  auto: boolean;
  /** A wrong move's refutation (the drill resets once it has played). */
  refute?: boolean;
}

/** A move clicked in the tree: the board shows it until "Back to the lesson". */
type TreePick = { kind: 'node'; node: LearnNode } | { kind: 'lead'; index: number };

/** Every `[%ts]` in the lesson (intros and notes), sorted: the video timeline's markers. */
function lessonMarks(chapters: LearnChapter[]): number[] {
  const out = new Set<number>();
  const walk = (nodes: LearnNode[]) =>
    nodes.forEach((n) => {
      if (n.ts != null) out.add(n.ts);
      walk(n.children);
    });
  chapters.forEach((c) => {
    if (c.introTs != null) out.add(c.introTs);
    walk(c.moves);
  });
  return [...out].sort((a, b) => a - b);
}

function feedbackText(t: Translator, f: LessonFeedback, name: string | null): string {
  switch (f.kind) {
    case 'wrong':
      return f.last ? t('lesson.wrongLast') : t('lesson.wrong');
    case 'covered':
      if (f.last) return name ? t('lesson.coveredLast', { name, san: f.san }) : t('lesson.coveredAnonLast', { san: f.san });
      return name ? t('lesson.covered', { name, san: f.san }) : t('lesson.coveredAnon', { san: f.san });
    case 'answer':
      return t('lesson.answer', { san: f.san });
    case 'good':
      return name ? t('lesson.good', { name, san: f.san }) : t('lesson.goodAnon', { san: f.san });
    case 'hint':
      return f.level === 1 ? t('lesson.hint1') : t('lesson.hint2');
  }
}

export interface LessonPlayerProps {
  /** The lesson: an annotated PGN converted by `npm run learn:sync` (src/generated/course-lessons/ or src/generated/courses/). */
  study: LearnStudy;
  /** Called by the last chapter's Finish button. */
  onFinish: () => void;
  /** Label for that button (default "Finish"). */
  finishLabel?: string;
  /** Shown above the header row (title, credit). */
  header?: ReactNode;
  /** The header row's back button (a course day: back to the course). */
  back?: { to: string; label: string };
  /**
   * The video to watch along with. Defaults to the study's own source video
   * from its first moment; a course day passes its clip instead.
   */
  video?: YouTubePlayer;
  /** Title for the embedded video frame. */
  videoTitle?: string;
  /**
   * Who wrote the notes that have no `[%ts]` (a study's author). Set, those
   * notes are quotes credited to them; unset (course lessons), they are engine notes.
   */
  noteAuthor?: string;
  /** The chapter to open on (default 0); chapters up to it are open in the list. */
  initialChapter?: number;
  /** Called once each time a chapter is finished (its index). */
  onChapterComplete?: (index: number) => void;
}

/**
 * The interactive lesson player shared by the creator-course demo (/c/:slug)
 * and course days (/courses/:slug/:day): one panel beside the board, every
 * move playable, the video when you want it. Works with no video at all.
 *
 * Each chapter's lead-in autoplays, then `learnDrillStore` (lesson mode)
 * drills it line by line. The header row has the way back and one chapter
 * control ("Chapter 2 of 5: name") that expands to the chapter list. The side
 * panel holds, top to bottom, "Watch the video" (it opens in place, and the
 * panel widens so the clip is big), the instruction with the note, the To do
 * / Missed / Correct counters with one button, and the move tree (every
 * revealed move previews its position). On phones the video and instruction
 * sit above the board and the rest below it. A note with a `[%ts]` is the
 * creator's own words, shown as a quote with their name and the moment; one
 * without is an engine note. A wrong move shows on the board (its refutation
 * played quickly), then the position resets by itself; after the third miss
 * at one move the answer shows and plays.
 */
export function LessonPlayer({
  study: course,
  onFinish,
  finishLabel,
  header,
  back,
  video: videoProp,
  videoTitle,
  noteAuthor,
  initialChapter,
  onChapterComplete,
}: LessonPlayerProps) {
  const t = useT();
  const chapters = course.chapterData;
  const firstChapter = Math.min(Math.max(0, Math.floor(initialChapter ?? 0)), Math.max(0, chapters.length - 1));
  const [index, setIndex] = useState(firstChapter);
  const [reached, setReached] = useState(firstChapter);
  const [finished, setFinished] = useState<ReadonlySet<number>>(() => new Set());
  // Plies of the chapter's lead-in shown so far; null once the drill runs.
  const [leadPly, setLeadPly] = useState<number | null>(null);
  const [preview, setPreview] = useState<LinePreview | null>(null);
  const [pick, setPick] = useState<TreePick | null>(null);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  // The moment the video should show (`n` makes a repeat of the same time a new seek).
  const [videoAt, setVideoAt] = useState<{ ts: number; n: number } | null>(null);
  const chapter = chapters[index];
  const leadIn = useMemo(() => chapter.leadIn ?? [], [chapter]);
  const drill = useLearnDrillStore();
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLDivElement>(null);
  const { autoplay } = useDrillFeedbackPrefs();
  const source = course.source;
  const speaker = source?.speaker ?? source?.channel ?? course.author;
  // Who "covers" or "plays" a move in the feedback copy; unnamed, it's "the video".
  const creator = source?.speaker ?? source?.channel ?? null;
  const marks = useMemo(() => lessonMarks(chapters), [chapters]);
  const seekVideo = (ts: number | null | undefined) => {
    if (ts == null) return;
    setVideoAt((v) => ({ ts, n: (v?.n ?? 0) + 1 }));
  };

  // The drill asks the engine about wrong moves while a lesson is open.
  useEffect(() => {
    setLessonEngine(stockfishLessonEngine);
    return () => setLessonEngine(null);
  }, []);

  // The board is sized to the viewport; when the page header pushes it below
  // the fold, bring the player to the top once so board and panel both show.
  // (After a beat: the board chunk loads lazily, so measure once it's laid out.)
  useEffect(() => {
    const timer = setTimeout(() => {
      const el = rootRef.current;
      if (!el || window.scrollY > 0) return;
      const board = el.querySelector('cg-board') ?? el;
      const target = el.querySelector<HTMLElement>('[data-testid=lesson-header]') ?? el;
      if (board.getBoundingClientRect().bottom > window.innerHeight) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 400);
    return () => clearTimeout(timer);
  }, []);

  const startDrill = (c: LearnChapter) => useLearnDrillStore.getState().start(c, { runs: true, refute: true });

  useEffect(() => {
    setPreview(null);
    setPick(null);
    if (chapter.leadIn?.length) {
      useLearnDrillStore.getState().reset();
      setLeadPly(0);
    } else {
      setLeadPly(null);
      startDrill(chapter);
    }
    return () => useLearnDrillStore.getState().reset();
  }, [chapter]);

  // Autoplay the moves that reach the chapter's position, then start the drill.
  useEffect(() => {
    if (leadPly == null) return;
    if (leadPly >= leadIn.length) {
      setLeadPly(null);
      startDrill(chapter);
      return;
    }
    const timer = setTimeout(() => setLeadPly(leadPly + 1), leadPly === 0 ? 700 : LEAD_IN_MS);
    return () => clearTimeout(timer);
  }, [leadPly, leadIn.length, chapter]);

  // Step a line, then hold its final position.
  useEffect(() => {
    if (!preview || !preview.auto || preview.ply >= preview.line.moves.length) return;
    const step = preview.refute ? REFUTE_STEP_MS : LINE_STEP_MS;
    const timer = setTimeout(() => setPreview((p) => (p ? { ...p, ply: p.ply + 1 } : p)), preview.ply === 0 ? 400 : step);
    return () => clearTimeout(timer);
  }, [preview]);

  // A new message or move ends any line (or picked move) being shown.
  useEffect(() => setPreview(null), [drill.message, drill.path]);
  useEffect(() => setPick(null), [drill.path, drill.runIndex, drill.review]);

  // A wrong move: keep it on the board and play its refutation (with the
  // autoplay setting off, just hold on the wrong move)...
  const refutation = drill.phase === 'refute' ? drill.refutation : null;
  useEffect(() => {
    if (!refutation) {
      setPreview((p) => (p?.refute ? null : p));
      return;
    }
    const line: CommentLine = { fen: refutation.fromFen, moves: [refutation.wrong, ...refutation.moves] };
    setPreview({ line, ply: 1, auto: !refutation.pending && autoplay && refutation.moves.length > 0, refute: true });
    // The autoplay setting is read once per refutation, not re-applied when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refutation]);

  // ...then the position resets by itself.
  const lineDone = !!preview?.refute && (!preview.auto || preview.ply >= preview.line.moves.length);
  useEffect(() => {
    if (!refutation || refutation.pending || !lineDone) return;
    const played = refutation.moves.length > 0 && autoplay;
    const timer = setTimeout(() => useLearnDrillStore.getState().retry(), played ? RESET_AFTER_LINE_MS : RESET_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refutation, lineDone]);

  // Each new moment moves the video to it, paused. A closed video doesn't
  // follow; opening it shows the moment you're on.
  useEffect(() => seekVideo(drill.messageTs), [drill.messageTs, drill.message]);
  const ownVideo = useYouTubePlayer(!videoProp && source ? youtubeIdFromUrl(source.url) : null, {
    start: chapters[0]?.introTs ?? 0,
  });
  const video = videoProp ?? ownVideo;
  useEffect(() => {
    if (videoOpen && videoAt) video.seek(videoAt.ts, { play: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoOpen, videoAt]);
  const openVideo = (ts?: number | null) => {
    setVideoOpen(true);
    seekVideo(ts);
    requestAnimationFrame(() => videoRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  // Escape folds the chapter list away.
  useEffect(() => {
    if (!chaptersOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChaptersOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [chaptersOpen]);

  const onChapter = drill.chapter?.id === chapter.id;
  const isLast = index + 1 >= chapters.length;
  const hasNextRun = onChapter && !drill.review && drill.runIndex + 1 < drill.runs.length;
  const chapterOver = onChapter && drill.phase === 'done' && !hasNextRun;
  const onChapterCompleteRef = useRef(onChapterComplete);
  onChapterCompleteRef.current = onChapterComplete;
  useEffect(() => {
    if (!chapterOver) return;
    setFinished((f) => (f.has(index) ? f : new Set([...f, index])));
    // Every finish counts (a restarted chapter finished again calls it again).
    onChapterCompleteRef.current?.(index);
  }, [chapterOver, index]);

  const restartChapter = () => {
    setChaptersOpen(false);
    setPreview(null);
    setPick(null);
    if (leadIn.length > 0) {
      useLearnDrillStore.getState().reset();
      setLeadPly(0);
    } else {
      setLeadPly(null);
      startDrill(chapter);
    }
  };
  const goToChapter = (i: number) => {
    setChaptersOpen(false);
    setReached((r) => Math.max(r, i));
    if (i === index) restartChapter();
    else setIndex(i);
  };
  const nextChapter = () => (isLast ? onFinish() : goToChapter(index + 1));
  const skipLeadIn = () => setLeadPly(leadIn.length);
  const missed = chapterOver ? missedToReplay(drill).length : 0;
  const backToLesson = () => {
    setPick(null);
    setPreview((p) => (p?.refute ? p : null));
  };
  const previewing = pick != null || (preview != null && !preview.refute);

  // Space / Enter does what the main button would: go back to the lesson,
  // skip the setup, continue past a note, the next line or chapter. Never a hint.
  const primary = useRef<() => void>(() => {});
  primary.current = () => {
    if (previewing) backToLesson();
    else if (leadPly != null) skipLeadIn();
    else if (drill.phase === 'explain') drill.next();
    else if (drill.phase === 'done' && hasNextRun) drill.nextRun();
    else if (chapterOver) nextChapter();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      // Drop focus so the keyup doesn't also click whichever button had it.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      primary.current();
    };
    // Clicking the video moves keyboard focus into the YouTube frame, where
    // our Space handler can't hear it. Take focus back after the click lands.
    const onBlur = () =>
      setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') rootRef.current?.focus({ preventScroll: true });
      }, 0);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Positions a quoted line may start from, most specific first.
  const lineStarts = useMemo(
    () => [
      ...(drill.messageFen ? [drill.messageFen] : []),
      drillFen(drill) || chapter.startFen,
      ...drill.path.map((n) => n.fen).reverse(),
      chapter.startFen,
      ...leadIn.map((m) => m.fen).reverse(),
      STANDARD_FEN,
    ],
    [drill, chapter, leadIn],
  );

  // --- what the panel says -------------------------------------------------
  const counts = onChapter ? decisionCounts(drill) : { todo: chapterDecisions(chapter), missed: 0, correct: 0 };
  const runCount = onChapter && !drill.review ? drill.runs.length : 1;
  const branch = onChapter && !drill.review && drill.runIndex > 0 ? drill.runs[drill.runIndex].path : null;
  const branchLabel = branch?.length ? numbered(branch.at(-2)?.fen ?? chapter.startFen, [branch.at(-1)!.san]) : null;
  const task = chapter.orientation === 'white' ? t('lesson.findWhite') : t('lesson.findBlack');

  /** A note: the creator's quote (it has a `[%ts]`) or an engine note. */
  const note = (text: string, ts: number | null, fen: string | null) => {
    const starts = fen ? [fen, ...lineStarts] : lineStarts;
    const parts = splitCommentLines(text, starts).map((seg, i) =>
      seg.line ? (
        <button
          key={i}
          type="button"
          onClick={() => {
            setPick(null);
            setPreview({ line: seg.line!, ply: 0, auto: true });
          }}
          className={clsx(
            'font-semibold underline decoration-dotted underline-offset-2 hover:text-accent',
            preview?.line === seg.line && 'text-accent',
          )}
          data-testid="course-line"
        >
          {seg.text}
        </button>
      ) : (
        <span key={i}>{seg.text}</span>
      ),
    );
    if (ts == null && noteAuthor) {
      return (
        <figure className="border-l-4 border-gold-dark pl-3 flex flex-col gap-1" data-testid="course-quote">
          <blockquote className="text-[15px] text-text-primary leading-relaxed" data-testid="course-message">
            “{parts}”
          </blockquote>
          <figcaption className="text-[13px] text-text-primary" data-testid="course-speaker">
            {noteAuthor}
          </figcaption>
        </figure>
      );
    }
    if (ts == null) {
      return (
        <p className="text-sm text-text-primary leading-relaxed" data-testid="course-message">
          <span className="pill !h-6 !px-2 mr-2 align-middle">{t('lesson.engine')}</span>
          {parts}
        </p>
      );
    }
    return (
      <figure className="border-l-4 border-gold-dark pl-3 flex flex-col gap-1" data-testid="course-quote">
        <blockquote className="text-[15px] text-text-primary leading-relaxed" data-testid="course-message">
          “{parts}”
        </blockquote>
        <figcaption className="text-[13px] text-text-primary flex flex-wrap items-center gap-x-1">
          <span data-testid="course-speaker">{speaker}</span>
          <span aria-hidden>·</span>
          {video.src ? (
            <button
              type="button"
              onClick={() => openVideo(ts)}
              className="font-mono underline underline-offset-2 hover:text-accent min-h-7"
              data-testid="course-watch"
              aria-label={`${t('lesson.watchMoment')} (${clock(ts)})`}
            >
              ▶ {clock(ts)}
            </button>
          ) : (
            <span className="font-mono">{clock(ts)}</span>
          )}
        </figcaption>
      </figure>
    );
  };
  const taskLine = (text: string, tone?: 'miss') => (
    <p
      className={clsx('font-sans font-bold text-lg leading-snug', tone === 'miss' ? 'text-incorrect' : 'text-text-primary')}
      data-testid="course-status"
    >
      {text}
    </p>
  );

  let instruction: ReactNode;
  if (pick?.kind === 'lead') {
    const m = leadIn[pick.index];
    // The last lead-in move is the chapter's start: its intro, when it has one.
    instruction =
      pick.index === leadIn.length - 1 && chapter.intro
        ? note(chapter.intro, chapter.introTs ?? null, chapter.startFen)
        : taskLine(moveLabel(m.fen, m.san));
  } else if (pick?.kind === 'node') {
    instruction = pick.node.comment
      ? note(pick.node.comment, pick.node.ts ?? null, pick.node.fen)
      : taskLine(moveLabel(pick.node.fen, pick.node.san));
  } else if (leadPly != null) {
    instruction = taskLine(t('lesson.settingUp'));
  } else if (drill.phase === 'replay' && !drill.review) {
    instruction = taskLine(t('lesson.settingUpLine'));
  } else if (drill.phase === 'explain' && drill.message) {
    instruction = note(drill.message, drill.messageTs, drill.messageFen);
  } else if (drill.phase === 'done') {
    instruction = taskLine(
      hasNextRun ? t('lesson.lineDone') : drill.review ? t('lesson.replayDone') : t('lesson.chapterDone', { n: index + 1 }),
    );
  } else {
    // A decision: the task, or what became of the last try.
    const pending = drill.phase === 'refute' && drill.refutation?.pending;
    const f = drill.feedback;
    // The creator's (or engine's) note on the move just tried.
    const tried = f?.kind === 'covered' || f?.kind === 'good';
    instruction = (
      <>
        {pending
          ? taskLine(t('lesson.checking'))
          : f
            ? taskLine(feedbackText(t, f, creator), f.kind === 'wrong' || f.kind === 'covered' ? 'miss' : undefined)
            : taskLine(task)}
        {drill.phase === 'refute' && drill.refutation?.engineText && !drill.refutation.good && (
          <p className="text-sm text-text-primary" data-testid="course-refutation-text">
            {drill.refutation.engineText}
          </p>
        )}
        {tried && drill.message && note(drill.message, drill.messageTs, drill.messageFen)}
        {drill.aside && (
          <p className="text-sm text-text-primary" data-testid="course-aside">
            {drill.aside}
          </p>
        )}
      </>
    );
  }

  let buttons: ReactNode;
  if (previewing) {
    buttons = (
      <button type="button" className="btn-primary" onClick={backToLesson} data-testid="lesson-back-to-lesson">
        {t('lesson.backToLesson')} <SpaceHint />
      </button>
    );
  } else if (leadPly != null) {
    buttons = (
      <button type="button" className="btn-outline" onClick={skipLeadIn} data-testid="lesson-skip">
        {t('lesson.skip')} <SpaceHint />
      </button>
    );
  } else if (drill.phase === 'explain') {
    buttons = (
      <button type="button" className="btn-primary" onClick={drill.next} data-testid="course-continue">
        {t('lesson.continue')} <SpaceHint />
      </button>
    );
  } else if (drill.phase === 'done' && hasNextRun) {
    buttons = (
      <button type="button" className="btn-primary" onClick={() => drill.nextRun()} data-testid="course-next">
        {t('lesson.nextLine')} <SpaceHint />
      </button>
    );
  } else if (chapterOver) {
    buttons = (
      <>
        {missed > 0 && (
          <button type="button" className="btn-ghost" onClick={() => drill.replayMissed()} data-testid="lesson-replay-missed">
            {t('lesson.replayMissed', { count: missed })}
          </button>
        )}
        <button type="button" className="btn-primary" onClick={nextChapter} data-testid="course-next">
          {isLast ? (finishLabel ?? t('lesson.finish')) : t('lesson.nextChapter')} <SpaceHint />
        </button>
      </>
    );
  } else if (drill.phase !== 'answer') {
    buttons = (
      <button
        type="button"
        className="btn-outline"
        onClick={drill.hint}
        disabled={drill.phase !== 'yourMove' || drill.hintLevel >= 2}
        data-testid="lesson-hint"
      >
        {t('lesson.showHint')}
      </button>
    );
  }

  // --- the board ------------------------------------------------------------
  let boardFen: string;
  let boardLastMove: [string, string] | null;
  let boardShapes = drill.shapes;
  if (pick?.kind === 'lead') {
    boardFen = leadIn[pick.index].fen;
    boardLastMove = uciPair(leadIn[pick.index].uci);
    boardShapes = [];
  } else if (pick?.kind === 'node') {
    boardFen = pick.node.fen;
    boardLastMove = uciPair(pick.node.uci);
    boardShapes = pick.node.shapes ?? [];
  } else if (leadPly != null) {
    boardFen = leadPly === 0 ? STANDARD_FEN : leadIn[leadPly - 1].fen;
    boardLastMove = leadPly === 0 ? null : uciPair(leadIn[leadPly - 1].uci);
    boardShapes = [];
  } else if (preview) {
    const m = preview.line.moves[preview.ply - 1];
    boardFen = m?.fen ?? preview.line.fen;
    boardLastMove = m ? uciPair(m.uci) : null;
    boardShapes = [];
  } else {
    boardFen = drillFen(drill) || chapter.startFen;
    const last = drill.path.at(-1);
    boardLastMove = last ? uciPair(last.uci) : null;
  }
  const yourMove = !pick && !preview && leadPly == null && drill.phase === 'yourMove';

  // --- the move tree --------------------------------------------------------
  const deciding = onChapter && (drill.phase === 'yourMove' || drill.phase === 'refute' || drill.phase === 'answer');
  const holeAt = deciding ? (drill.path.at(-1)?.id ?? 'root') : null;
  const selectedId =
    pick?.kind === 'node' ? pick.node.id : !pick && !holeAt && leadPly == null ? (drill.path.at(-1)?.id ?? null) : null;
  const selectedLeadIn =
    pick?.kind === 'lead'
      ? pick.index
      : pick
        ? null
        : leadPly != null
          ? leadPly > 0
            ? leadPly - 1
            : null
          : onChapter && drill.path.length === 0 && !holeAt && leadIn.length > 0
            ? leadIn.length - 1
            : null;
  const onPickNode = (node: LearnNode) => {
    setPreview((p) => (p?.refute ? p : null));
    setPick({ kind: 'node', node });
    seekVideo(node.ts);
  };

  const counter = (label: string, n: number, dot: string, testId: string) => (
    <span className="inline-flex items-center gap-1.5" data-testid={testId}>
      <i className={clsx('inline-block h-[11px] w-[11px] border-[1.5px] border-text-primary', dot)} aria-hidden />
      {label} <span className="font-mono tabular-nums">{n}</span>
    </span>
  );

  // The video, folded away until asked for; open, it is as big as the layout allows.
  const videoSlot = video.src ? (
    videoOpen ? (
      <div ref={videoRef} className="scroll-mt-20 lg:scroll-mt-4">
        <LessonVideo
          player={video}
          title={videoTitle ?? source?.title ?? course.title}
          marks={marks}
          onClose={() => setVideoOpen(false)}
        />
      </div>
    ) : (
      <button
        type="button"
        className="flex h-11 w-full items-center gap-2 px-3 border-[1.5px] border-text-primary font-mono text-[13px] font-semibold text-text-primary hover:bg-accent/10"
        onClick={() => openVideo()}
        aria-expanded={false}
        data-testid="lesson-video-toggle"
      >
        <VideoIcon className="h-[18px] w-[18px] shrink-0" />
        <span className="flex-1 text-left">{t('lesson.watchVideo')}</span>
        <ChevronIcon className="h-4 w-4 rotate-90" />
      </button>
    )
  ) : null;
  const wide = videoOpen && !!video.src;

  return (
    <div ref={rootRef} tabIndex={-1} className="flex flex-col gap-3 outline-none" data-testid="lesson-player">
      {header && <header className="flex flex-col gap-2">{header}</header>}

      <div className="flex flex-col gap-2 scroll-mt-20 lg:scroll-mt-4" data-testid="lesson-header">
        <div className="flex items-center gap-2">
          {back && (
            <Link
              to={back.to}
              className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center border-[1.5px] border-text-primary text-text-primary hover:bg-accent/10"
              aria-label={t('lesson.back')}
              title={back.label}
              data-testid="lesson-back"
            >
              <ChevronIcon className="h-4 w-4 rotate-180" />
            </Link>
          )}
          <button
            type="button"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 py-1.5 border-[1.5px] border-text-primary text-left text-text-primary hover:bg-accent/10"
            onClick={() => setChaptersOpen((o) => !o)}
            aria-expanded={chaptersOpen}
            aria-controls="lesson-chapters"
            data-testid="lesson-chapters-toggle"
          >
            <h2 className="min-w-0 flex-1 line-clamp-2 font-sans text-base font-semibold leading-snug">
              <span data-testid="course-chapter-label">{t('lesson.chapterOf', { n: index + 1, total: chapters.length })}</span>
              {': '}
              <span data-testid="lesson-chapter-title">{chapter.name}</span>
            </h2>
            <ChevronIcon className={clsx('h-4 w-4 shrink-0 transition-transform', chaptersOpen ? '-rotate-90' : 'rotate-90')} />
          </button>
        </div>
        {chaptersOpen && (
          <ol
            id="lesson-chapters"
            aria-label={t('lesson.chapters')}
            className="border-[1.5px] border-text-primary bg-surface flex flex-col py-1"
            data-testid="lesson-chapter-menu"
          >
            {chapters.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={i > Math.max(reached, index)}
                  onClick={() => goToChapter(i)}
                  aria-current={i === index ? 'step' : undefined}
                  className={clsx(
                    'flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-text-primary hover:bg-accent/10 disabled:opacity-50 disabled:hover:bg-transparent',
                    i === index && 'bg-accent/15 font-semibold',
                  )}
                >
                  <span className="font-mono text-xs w-5 shrink-0">
                    {finished.has(i) ? <CheckIcon className="h-4 w-4 text-correct" /> : i + 1}
                  </span>
                  <span className="min-w-0">{c.name}</span>
                </button>
              </li>
            ))}
            <li className="mt-1 border-t border-text-primary/15">
              <button
                type="button"
                onClick={restartChapter}
                className="w-full px-3 py-2 text-left text-sm font-semibold text-text-primary hover:bg-accent/10"
                data-testid="lesson-restart"
              >
                {t('lesson.restartChapter')}
              </button>
            </li>
          </ol>
        )}
      </div>

      {/* Phones: video, instruction, board, counters + button, moves. Web: the
          board left and one panel right (on phones the panel's children join
          the outer column through `contents`, so the board sits among them).
          With the video open the panel takes the larger share, so the clip is big. */}
      <div
        className={clsx(
          'flex flex-col gap-3 lg:grid lg:gap-x-5 lg:items-start',
          wide
            ? 'lg:grid-cols-[minmax(280px,min(calc(100vh_-_190px),440px))_minmax(420px,1fr)]'
            : 'lg:grid-cols-[minmax(300px,min(calc(100vh_-_190px),620px))_minmax(340px,1fr)]',
        )}
      >
        {/* Keep the whole board above the fold. */}
        <div className="order-3 lg:order-none lg:col-start-1 lg:row-start-1 w-full mx-auto max-w-[max(280px,calc(100svh_-_300px))] lg:max-w-none">
          <div
            className={clsx('border-4 transition-colors', yourMove ? 'border-gold-dark' : 'border-transparent')}
            data-testid="lesson-board"
            data-your-move={yourMove || undefined}
          >
            <BoardPanel
              fen={boardFen}
              orientation={chapter.orientation}
              movableFor={yourMove ? chapter.orientation : null}
              lastMove={boardLastMove}
              shapes={boardShapes}
              onMove={(m) => drill.play(`${m.from}${m.to}${m.promotion ?? ''}`)}
            />
          </div>
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-4 lg:col-start-2 lg:row-start-1 lg:border-2 lg:border-text-primary lg:bg-surface lg:p-4 lg:shadow-card min-w-0">
          {videoSlot && <div className="order-1 lg:order-none min-w-0">{videoSlot}</div>}

          <div className="order-2 lg:order-none flex flex-col gap-2 min-w-0" data-testid="course-coach">
            {(runCount > 1 || branchLabel) && !pick && (
              <p className="text-xs font-semibold text-text-primary" data-testid="course-line-label">
                {runCount > 1 && t('lesson.lineOf', { n: drill.runIndex + 1, total: runCount })}
                {branchLabel && runCount > 1 && ' · '}
                {branchLabel && <span data-testid="course-branch">{t('lesson.instead', { move: branchLabel })}</span>}
              </p>
            )}
            {instruction}
          </div>

          <div className="order-4 lg:order-none flex flex-wrap items-center justify-between gap-3" data-testid="lesson-actions">
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] font-semibold text-text-primary" data-testid="lesson-counters">
              {counter(t('lesson.todo'), counts.todo, 'bg-transparent', 'lesson-todo')}
              {counter(t('lesson.missed'), counts.missed, 'bg-incorrect', 'lesson-missed')}
              {counter(t('lesson.correct'), counts.correct, 'bg-correct', 'lesson-correct')}
            </div>
            <div className="flex flex-wrap gap-2 [&_.btn-primary]:mr-[3px] [&_.btn-primary]:mb-[3px]">{buttons}</div>
          </div>

          <div className="order-5 lg:order-none min-w-0 border-t border-text-primary/15 pt-3 lg:max-h-[40vh] lg:overflow-y-auto">
            <MoveTree
              variant="lesson"
              moves={chapter.moves}
              startFen={chapter.startFen}
              leadIn={leadPly != null ? leadIn.slice(0, leadPly) : leadIn}
              selectedLeadIn={selectedLeadIn}
              onSelectLeadIn={(i) => {
                setPreview((p) => (p?.refute ? p : null));
                setPick({ kind: 'lead', index: i });
              }}
              selectedId={selectedId}
              onSelect={onPickNode}
              isRevealed={(n) => onChapter && drill.revealed.has(n.id)}
              holeAt={holeAt}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function SpaceHint() {
  return (
    <kbd className="ml-1 hidden px-1.5 py-0.5 text-[0.65rem] font-mono border border-current/40 opacity-80 [@media(hover:hover)]:inline">Space</kbd>
  );
}
