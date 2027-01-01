import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { BoardPanel } from '../BoardPanel';
import { RefutationCover } from '../RefutationCover';
import { MoveTree } from '../learn/MoveTree';
import { ChevronIcon } from '../icons/ChevronIcon';
import { HintIcon } from '../icons/HintIcon';
import { CheckIcon } from '../icons/CheckIcon';
import { parseUciMove } from '../../chess/moveUtils';
import type { LearnChapter, LearnNode, LearnStudy } from '../../models/learn';
import { splitCommentLines, type CommentLine } from '../../learn/commentLines';
import { chapterDecisions } from '../../learn/lessonRuns';
import {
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
import { VideoStill } from './CourseThumbnail';
import { SessionSegments } from '../training/SessionSegments';
import { useMediaQuery } from '../../hooks/useMediaQuery';

function uciPair(uci: string): [string, string] {
  const m = parseUciMove(uci);
  return [m.from, m.to];
}

const STANDARD_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LEAD_IN_MS = 380;
const LINE_STEP_MS = 650;
/** A wrong move's refutation plays quickly. */
const REFUTE_STEP_MS = 420;
/** How long a wrong move stays before the position resets by itself. */
const RESET_AFTER_MS = 1100;
/** Another good move: time to read which one the creator plays. */
const GOOD_TOO_MS = 1900;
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
      if (f.mateIn) {
        const n = String(f.mateIn);
        return name
          ? t('lesson.goodMate', { name, san: f.san, main: f.main, n })
          : t('lesson.goodMateAnon', { san: f.san, main: f.main, n });
      }
      return name ? t('lesson.good', { name, san: f.san, main: f.main }) : t('lesson.goodAnon', { san: f.san, main: f.main });
    case 'hint':
      return f.level === 1 ? t('lesson.hint1') : t('lesson.hint2');
  }
}

/** The sources mark our own words inside a quote with [brackets]; on screen they only get in the way. */
const plainNote = (text: string) => text.replace(/\[([^\]]*)\]/g, '$1');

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
  /** The notes are PatternChess's own words (the endgame lessons). */
  ownNotes?: boolean;
  /** The chapter to open on (default 0); chapters up to it are open in the list. */
  initialChapter?: number;
  /** Called once each time a chapter is finished (its index). */
  onChapterComplete?: (index: number) => void;
  /** Where a lesson left halfway goes on: the chapter, and the moves found in it. */
  initialPlace?: { chapter: number; moves: number; found?: number; videoAt?: number | null };
  /** Called with the place in the lesson after every move found (never while replaying missed ones). */
  onPlace?: (place: { chapter: number; moves: number; found: number; total: number; videoAt?: number | null }) => void;
  /** The last chapter's last move is played (before any button). */
  onLastMove?: () => void;
  /** "Subscribe to Metal Eagle": the creator's channel, with what a click should record. */
  subscribe?: { name: string; url: string; onClick?: () => void };
}

/**
 * The interactive lesson player shared by the creator-course demo (/c/:slug),
 * studies and course days (/courses/:slug/:day): the board, and one panel
 * beside it (2026-12-19 redesign). Works with no video at all.
 *
 * Each chapter's lead-in autoplays, then `learnDrillStore` (lesson mode)
 * drills it line by line. The panel holds, top to bottom: the way back and the
 * chapter (a menu of chapters), "Watch the video" with its still, one progress
 * segment per move to find, what the creator said since your last move, and,
 * always in the same place, whose move it is with the one button (Hint, Next
 * line, Next chapter). Notes never stop play: your next move carries on. The
 * move tree folds away behind "Moves".
 *
 * The screen never scrolls (`drill-grid` in src/index.css): only a long note
 * or the move tree scrolls inside the panel. On phones the board comes first
 * and the video takes the board's place while it is open.
 *
 * A note with a `[%ts]` is the creator's own words, shown as a quote with the
 * moment; one without is an engine note. A wrong move shows on the board (its
 * refutation played quickly), then the position resets by itself; after the
 * third miss at one move the answer shows and plays. Another good move counts:
 * the creator's move is played and the lesson goes on.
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
  ownNotes = false,
  initialChapter,
  onChapterComplete,
  initialPlace,
  onPlace,
  onLastMove,
  subscribe,
}: LessonPlayerProps) {
  const t = useT();
  const chapters = course.chapterData;
  const firstChapter = Math.min(Math.max(0, Math.floor(initialPlace?.chapter ?? initialChapter ?? 0)), Math.max(0, chapters.length - 1));
  const [index, setIndex] = useState(firstChapter);
  const [reached, setReached] = useState(firstChapter);
  const [finished, setFinished] = useState<ReadonlySet<number>>(
    () => new Set(initialPlace ? chapters.slice(0, firstChapter).map((_, i) => i) : []),
  );
  // Used once, by the chapter the lesson opens on.
  const resumeAt = useRef(initialPlace ? initialPlace.moves : 0);
  // Plies of the chapter's lead-in shown so far; null once the drill runs.
  const [leadPly, setLeadPly] = useState<number | null>(null);
  const [preview, setPreview] = useState<LinePreview | null>(null);
  const [pick, setPick] = useState<TreePick | null>(null);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [movesOpen, setMovesOpen] = useState(false);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  // The moment the video should show (`n` makes a repeat of the same time a new seek).
  const [videoAt, setVideoAt] = useState<{ ts: number; n: number } | null>(null);
  const chapter = chapters[index];
  const leadIn = useMemo(() => chapter.leadIn ?? [], [chapter]);
  const drill = useLearnDrillStore();
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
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

  const startDrill = (c: LearnChapter, found = 0) =>
    useLearnDrillStore.getState().start(c, { runs: true, refute: true, found });

  useEffect(() => {
    setPreview(null);
    setPick(null);
    const found = resumeAt.current;
    if (found > 0) {
      // Back where you left off: no setting up again.
      setLeadPly(null);
      startDrill(chapter, found);
    } else if (chapter.leadIn?.length) {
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

  // The refutation's sentence stays up until the next move (audit 4.5): the
  // board resets under it, and it's what the learner needs while they retry.
  const refuteText = drill.phase === 'refute' && !drill.refutation?.good ? (drill.refutation?.engineText ?? null) : null;
  const [keptRefute, setKeptRefute] = useState<string | null>(null);
  useEffect(() => {
    if (refuteText) setKeptRefute(refuteText);
  }, [refuteText]);
  useEffect(() => {
    if (drill.phase !== 'refute' && drill.phase !== 'yourMove') setKeptRefute(null);
  }, [drill.phase]);
  useEffect(() => setKeptRefute(null), [index, drill.runIndex, drill.review]);

  // ...then the position resets by itself.
  const lineDone = !!preview?.refute && (!preview.auto || preview.ply >= preview.line.moves.length);
  useEffect(() => {
    if (!refutation || refutation.pending || !lineDone) return;
    const played = refutation.moves.length > 0 && autoplay;
    const wait = refutation.good ? GOOD_TOO_MS : played ? RESET_AFTER_LINE_MS : RESET_AFTER_MS;
    const timer = setTimeout(() => useLearnDrillStore.getState().retry(), wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refutation, lineDone]);

  // Each new moment moves the video to it, paused. A closed video doesn't
  // follow; opening it shows the moment you're on.
  const momentTs = drill.messageTs ?? drill.notes.reduce<number | null>((ts, n) => n.ts ?? ts, null);
  useEffect(() => seekVideo(momentTs), [momentTs]);
  // Something new to read starts at its first line.
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [drill.notes, drill.message]);
  const ownVideo = useYouTubePlayer(!videoProp && source ? youtubeIdFromUrl(source.url) : null, {
    start: chapters[0]?.introTs ?? 0,
  });
  const video = videoProp ?? ownVideo;
  // A new moment moves a paused clip to it; one that's playing is left alone.
  useEffect(() => {
    if (videoOpen && videoAt && video.started() && !video.getInfo().playing) video.seek(videoAt.ts, { play: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoAt]);
  // Opening the clip plays it: a YouTube frame that was only moved to a moment
  // stays black until it plays. It goes on where it stopped last time.
  const videoLeftAt = useRef(initialPlace?.videoAt ?? null);
  const openVideo = (ts?: number | null) => {
    const from = ts ?? videoLeftAt.current ?? videoAt?.ts ?? video.start ?? 0;
    setVideoOpen(true);
    video.seek(from);
  };
  const closeVideo = () => {
    video.pause();
    setVideoOpen(false);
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
  const callbacks = useRef({ onChapterComplete, onPlace, onLastMove });
  callbacks.current = { onChapterComplete, onPlace, onLastMove };
  const decisions = useMemo(() => chapters.map(chapterDecisions), [chapters]);
  const found = onChapter && !drill.review ? drill.decisionLog.length : null;
  const total = useMemo(() => decisions.reduce((a, b) => a + b, 0), [decisions]);
  const placeRef = useRef({
    chapter: firstChapter,
    moves: initialPlace?.moves ?? 0,
    found: initialPlace?.found ?? 0,
  });
  useEffect(() => {
    if (!found) return;
    const before = decisions.slice(0, index).reduce((a, b) => a + b, 0);
    const over = found >= decisions[index] && index + 1 < decisions.length;
    placeRef.current = { chapter: over ? index + 1 : index, moves: over ? 0 : found, found: before + found };
    callbacks.current.onPlace?.({ ...placeRef.current, total, videoAt: videoLeftAt.current });
  }, [found, index, decisions, total]);
  // Remember where the clip is, every few seconds and when it pauses or closes.
  useEffect(() => {
    if (!videoOpen) return;
    const read = () => {
      const { currentTime } = video.getInfo();
      if (currentTime == null || !video.started()) return;
      const at = Math.floor(currentTime);
      if (videoLeftAt.current != null && Math.abs(at - videoLeftAt.current) < 1) return;
      videoLeftAt.current = at;
      callbacks.current.onPlace?.({ ...placeRef.current, total, videoAt: at });
    };
    const timer = setInterval(read, 5000);
    return () => {
      clearInterval(timer);
      read();
    };
  }, [videoOpen, video, total]);
  useEffect(() => {
    if (!chapterOver) return;
    setFinished((f) => (f.has(index) ? f : new Set([...f, index])));
    // Every finish counts (a restarted chapter finished again calls it again).
    callbacks.current.onChapterComplete?.(index);
    if (isLast) callbacks.current.onLastMove?.();
  }, [chapterOver, index, isLast]);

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
    resumeAt.current = 0;
    setReached((r) => Math.max(r, i));
    if (i === index) restartChapter();
    else setIndex(i);
  };
  const nextChapter = () => (isLast ? onFinish() : goToChapter(index + 1));
  const skipLeadIn = () => setLeadPly(leadIn.length);
  const missed = chapterOver ? missedToReplay(drill).length : 0;
  const backToLesson = () => {
    setMovesOpen(false);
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
  // One segment per move to find; the one at hand turns red with its first miss.
  const results = onChapter ? (drill.review ? drill.review.log : drill.decisionLog.map((d) => d.result)) : [];
  const toFind = onChapter && drill.review ? drill.review.queue.length : Math.max(decisions[index], results.length);
  const missedNow = onChapter && drill.currentMissed && results.length < toFind;
  const segments = [...results.map((r) => r === 'ok'), ...(missedNow ? [false] : [])];
  const runCount = onChapter && !drill.review ? drill.runs.length : 1;
  const branch = onChapter && !drill.review && drill.runIndex > 0 ? drill.runs[drill.runIndex].path : null;
  const branchLabel = branch?.length ? numbered(branch.at(-2)?.fen ?? chapter.startFen, [branch.at(-1)!.san]) : null;
  const task = chapter.orientation === 'white' ? t('train.panel.whiteToPlay') : t('train.panel.blackToPlay');

  /** A note: the creator's quote (it has a `[%ts]`) or an engine note. */
  const note = (text: string, ts: number | null, fen: string | null) => {
    const starts = fen ? [fen, ...lineStarts] : lineStarts;
    const parts = splitCommentLines(plainNote(text), starts).map((seg, i) =>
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
    // Our own lessons speak for themselves: no quote marks, no name under them.
    if (ts == null && ownNotes) {
      return (
        <p className="border-l-4 border-gold-dark pl-3 text-[15px] leading-snug text-text-primary lg:leading-relaxed" data-testid="course-message">
          {parts}
        </p>
      );
    }
    if (ts == null && noteAuthor) {
      return (
        <figure className="border-l-4 border-gold-dark pl-3 flex flex-col gap-1" data-testid="course-quote">
          <blockquote className="text-[15px] leading-snug text-text-primary lg:leading-relaxed" data-testid="course-message">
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
        <blockquote className="text-[15px] leading-snug text-text-primary lg:leading-relaxed" data-testid="course-message">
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
      className={clsx('font-sans text-base font-semibold leading-snug lg:text-lg', tone === 'miss' ? 'text-incorrect' : 'text-text-primary')}
      data-testid="course-status"
    >
      {text}
    </p>
  );

  // What was said (the panel's body) and where the drill stands (its last row).
  let said: ReactNode = null;
  let standing: ReactNode;
  const saidSoFar = drill.notes.map((n, i) => <Fragment key={`${n.fen}-${i}`}>{note(n.text, n.ts, n.fen)}</Fragment>);
  if (pick?.kind === 'lead') {
    const m = leadIn[pick.index];
    // The last lead-in move is the chapter's start: its intro, when it has one.
    if (pick.index === leadIn.length - 1 && chapter.intro) said = note(chapter.intro, chapter.introTs ?? null, chapter.startFen);
    standing = taskLine(moveLabel(m.fen, m.san));
  } else if (pick?.kind === 'node') {
    if (pick.node.comment) said = note(pick.node.comment, pick.node.ts ?? null, pick.node.fen);
    standing = taskLine(moveLabel(pick.node.fen, pick.node.san));
  } else if (leadPly != null) {
    standing = taskLine(t('lesson.settingUp'));
  } else if (drill.phase === 'replay' && !drill.review) {
    standing = taskLine(t('lesson.settingUpLine'));
  } else if (drill.phase === 'done') {
    said = saidSoFar;
    standing = taskLine(
      hasNextRun ? t('lesson.lineDone') : drill.review ? t('lesson.replayDone') : t('lesson.chapterDone', { n: index + 1 }),
    );
  } else {
    // A decision: whose move it is, or what became of the last try.
    const pending = drill.phase === 'refute' && drill.refutation?.pending;
    const f = drill.feedback;
    // The creator's (or engine's) note on the move just tried.
    const tried = f?.kind === 'covered' || f?.kind === 'good';
    const refuting = drill.phase === 'refute';
    const line = refuting ? refuteText : keptRefute;
    said = (
      <>
        {line && (
          <p className="text-text-primary" data-testid="course-refutation-text">
            {line}
          </p>
        )}
        {/* While the refutation plays, only the note on the move tried: older quotes are about other moves. */}
        {tried && drill.message ? note(drill.message, drill.messageTs, drill.messageFen) : refuting ? null : saidSoFar}
      </>
    );
    standing = pending
      ? taskLine(t('lesson.checking'))
      : f
        ? taskLine(feedbackText(t, f, creator), f.kind === 'wrong' || f.kind === 'covered' ? 'miss' : undefined)
        : drill.phase === 'opponent'
          ? taskLine(t(chapter.orientation === 'white' ? 'train.panel.blackToPlay' : 'train.panel.whiteToPlay'))
          : taskLine(task);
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
  } else if (drill.phase === 'done' && hasNextRun) {
    buttons = (
      <button type="button" className="btn-primary" onClick={() => drill.nextRun()} data-testid="course-next">
        {t('lesson.nextLine')} <SpaceHint />
      </button>
    );
  } else if (chapterOver) {
    // On its own full-width row (`stacked` below): it has to fit beside nothing.
    buttons = (
      <button type="button" className="btn-primary w-full" onClick={nextChapter} data-testid="course-next">
        {isLast ? (finishLabel ?? t('lesson.finish')) : t('lesson.nextChapter')} <SpaceHint />
      </button>
    );
  } else if (drill.phase !== 'answer') {
    buttons = (
      <button
        type="button"
        className="btn-outline inline-flex items-center gap-1.5"
        onClick={drill.hint}
        disabled={drill.phase !== 'yourMove' || drill.hintLevel >= 2}
        data-testid="lesson-hint"
      >
        <HintIcon className="h-4 w-4" />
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

  // Between notes the clip stays at the last moment.
  const videoFrom = videoLeftAt.current ?? momentTs ?? videoAt?.ts ?? video.start ?? null;
  const videoLabel = videoFrom != null ? clock(videoFrom) : null;
  const videoCredit = creator ?? t('lesson.theVideo');
  const videoId = source ? youtubeIdFromUrl(source.url) : null;
  const openLesson = videoOpen && !!video.src;
  const stacked = chapterOver && !previewing && !(openLesson && !isDesktop);
  // On a phone the clip takes the board's place, so the last row leads back to it.
  if (openLesson && !isDesktop) {
    standing = null;
    buttons = (
      <button type="button" className="btn-primary" onClick={closeVideo} data-testid="lesson-back-to-board">
        {t('lesson.backToBoard')}
      </button>
    );
  }
  const videoPanel = openLesson ? (
    <LessonVideo
      player={video}
      title={videoTitle ?? source?.title ?? course.title}
      marks={marks}
      still={<VideoStill videoId={videoId} className="h-full w-full" />}
      moment={momentTs ?? videoAt?.ts ?? null}
      onClose={closeVideo}
    />
  ) : null;
  // "Subscribe to Metal Eagle" and the folded move tree: under the notes on
  // desktop, in the chapter menu on phones.
  const subscribeLink = subscribe && (
    <a
      href={subscribe.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={subscribe.onClick}
      className="underline underline-offset-2 hover:text-accent"
      data-testid="lesson-subscribe"
    >
      {t('lesson.subscribe', { name: subscribe.name })}
    </a>
  );
  const movesToggle = (
    <button
      type="button"
      className="underline underline-offset-2 hover:text-accent"
      onClick={() => {
        setChaptersOpen(false);
        if (movesOpen) backToLesson();
        else setMovesOpen(true);
      }}
      aria-expanded={movesOpen}
      data-testid="lesson-moves-toggle"
    >
      {movesOpen ? t('lesson.hideMoves') : t('lesson.showMoves')}
    </button>
  );

  return (
    <div ref={rootRef} tabIndex={-1} className="flex flex-col gap-3 outline-none" data-testid="lesson-player">
      {header && <header className="flex flex-col gap-2">{header}</header>}

      <div
        className={clsx(
          'drill-grid lesson-grid grid gap-6',
          openLesson ? 'lg:grid-cols-[minmax(280px,1fr)_minmax(420px,1.3fr)]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]',
        )}
        data-video={openLesson || undefined}
        data-testid="lesson-stage"
      >
        <div className="drill-col flex min-w-0 flex-col gap-3">
          {/* Phones: the clip (which shows its own board) takes the board's place. */}
          {openLesson && !isDesktop && <div className="lesson-video-box">{videoPanel}</div>}
          <div
            className={clsx(
              'mx-auto w-full max-w-[min(640px,calc(100dvh-var(--board-chrome,5rem)))] outline outline-4 transition-[outline-color]',
              yourMove ? 'outline-gold-dark' : 'outline-transparent',
              openLesson && 'hidden lg:block',
            )}
            data-testid="lesson-board"
            data-your-move={yourMove || undefined}
          >
            <div className="relative">
            {/* A wrong move's line (audit 3.12): labelled, and one tap retries at once. */}
            {refutation && !refutation.pending && !refutation.good && (
              <RefutationCover
                onTap={() => useLearnDrillStore.getState().retry()}
                watching={autoplay && refutation.moves.length > 0}
                testId="lesson-refutation-cover"
              />
            )}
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
        </div>

        <aside className="card drill-panel flex min-w-0 flex-col gap-4" data-testid="lesson-panel">
          <header className="relative flex items-stretch gap-2" data-testid="lesson-header">
            {/* While the clip is open the way back leads out of the clip, never out of the lesson. */}
            {back && !openLesson && (
              <Link
                to={back.to}
                className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 border-2 border-text-primary px-2 text-sm font-semibold text-text-primary hover:bg-accent/10"
                aria-label={t('lesson.back')}
                data-testid="lesson-back"
              >
                <ChevronIcon className="h-4 w-4 rotate-180" />
                <span className="hidden lg:inline">{back.label}</span>
              </Link>
            )}
            <button
              type="button"
              className="flex h-11 min-w-0 flex-1 items-center gap-2 border-2 border-text-primary px-3 text-left text-text-primary hover:bg-accent/10"
              onClick={() => setChaptersOpen((o) => !o)}
              aria-expanded={chaptersOpen}
              aria-controls="lesson-chapters"
              data-testid="lesson-chapters-toggle"
            >
              <h2 className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-tight">
                {chapters.length > 1 && (
                  <span className="mr-1.5 font-mono tabular-nums" data-testid="course-chapter-label">
                    {`${index + 1}/${chapters.length}`}
                  </span>
                )}
                <span data-testid="lesson-chapter-title">{chapter.name}</span>
              </h2>
              <ChevronIcon className={clsx('h-4 w-4 shrink-0 transition-transform', chaptersOpen ? '-rotate-90' : 'rotate-90')} />
            </button>
            {!isDesktop && video.src && (
              <button
                type="button"
                className="relative shrink-0 border-2 border-text-primary"
                onClick={() => (videoOpen ? closeVideo() : openVideo())}
                aria-expanded={videoOpen}
                aria-label={videoOpen ? t('lesson.closeVideo') : t('lesson.watchVideo')}
                data-testid="lesson-video-toggle"
              >
                <VideoStill videoId={videoId} className="h-10" />
              </button>
            )}
            {chaptersOpen && (
              <div
                id="lesson-chapters"
                className="absolute inset-x-0 top-12 z-30 max-h-[min(60dvh,420px)] overflow-y-auto border-2 border-text-primary bg-surface shadow-card"
                data-testid="lesson-chapter-menu"
              >
                <ol aria-label={t('lesson.chapters')} className="flex flex-col py-1">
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
                </ol>
                <div className="flex flex-col items-start gap-3 border-t-2 border-text-primary/15 px-3 py-3 text-sm font-semibold text-text-primary">
                  <button
                    type="button"
                    onClick={restartChapter}
                    className="underline underline-offset-2 hover:text-accent"
                    data-testid="lesson-restart"
                  >
                    {t('lesson.restartChapter')}
                  </button>
                  {!isDesktop && movesToggle}
                  {!isDesktop && subscribeLink}
                </div>
              </div>
            )}
          </header>

          <div ref={bodyRef} className="drill-panel-body flex min-w-0 flex-col gap-4" data-testid="course-coach">
            {isDesktop && video.src && (
              openLesson ? (
                <div className="lesson-video-box">{videoPanel}</div>
              ) : (
                <button
                  type="button"
                  className="grid w-full shrink-0 grid-cols-[104px_minmax(0,1fr)] items-center gap-3.5 border-2 border-text-primary bg-accent/10 p-2 text-left text-text-primary hover:border-gold-dark [@media(max-height:560px)]:grid-cols-[56px_minmax(0,1fr)] [@media(max-height:560px)]:p-1"
                  onClick={() => openVideo()}
                  aria-expanded={false}
                  data-testid="lesson-video-toggle"
                >
                  <VideoStill videoId={videoId} className="w-full" />
                  <span className="min-w-0">
                    <span className="block text-[17px] font-semibold leading-snug">{t('lesson.watchVideo')}</span>
                    {/* Short screens: the notes need the room, and each one names its moment. */}
                    <span className="block text-sm [@media(max-height:560px)]:hidden">
                      {videoLabel ? t('lesson.videoFrom', { time: videoLabel, name: videoCredit }) : videoCredit}
                    </span>
                  </span>
                </button>
              )
            )}
            <SessionSegments
              results={segments}
              total={toFind}
              current={onChapter && !missedNow && drill.phase !== 'done'}
              className="shrink-0"
            />
            {(runCount > 1 || branchLabel) && !pick && (
              <p className="text-sm font-semibold text-text-primary" data-testid="course-line-label">
                {runCount > 1 && t('lesson.lineOf', { n: drill.runIndex + 1, total: runCount })}
                {branchLabel && runCount > 1 && ' · '}
                {branchLabel && <span data-testid="course-branch">{t('lesson.instead', { move: branchLabel })}</span>}
              </p>
            )}
            {said}
            {movesOpen && (
              <div className="min-w-0 border-t-2 border-text-primary/15 pt-3" data-testid="lesson-moves">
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
            )}
          </div>

          {/* Always the panel's last row: whose move it is, and the one button.
              A finished chapter stacks: what's done and the replay, then the button. */}
          <div
            className={clsx(
              'flex shrink-0 gap-3 [&_.btn-primary]:mb-[3px]',
              stacked ? 'flex-col gap-2' : 'items-center justify-between [&_.btn-primary]:mr-[3px]',
            )}
            data-testid="lesson-actions"
          >
            <div className={clsx('min-w-0', stacked && 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1')}>
              <div className="min-w-0" role="status">
                {standing}
              </div>
              {stacked && missed > 0 && (
                <button
                  type="button"
                  className="text-sm font-semibold text-text-primary underline underline-offset-2 hover:text-accent"
                  onClick={() => drill.replayMissed()}
                  data-testid="lesson-replay-missed"
                >
                  {t('lesson.replayMissed', { count: missed })}
                </button>
              )}
            </div>
            <div className={clsx('flex gap-2', stacked ? 'pr-[3px]' : 'shrink-0 flex-wrap justify-end')}>{buttons}</div>
          </div>
          {isDesktop && (
            <div className="flex shrink-0 items-center justify-between gap-3 text-sm text-text-primary">
              {movesToggle}
              {subscribeLink}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function SpaceHint() {
  return (
    <kbd className="ml-1 hidden px-1.5 py-0.5 text-[0.65rem] font-mono border border-current/40 opacity-80 [@media(hover:hover)]:inline">Space</kbd>
  );
}
