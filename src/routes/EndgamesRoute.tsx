import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useGames } from '../hooks/useGames';
import { usePracticeEndgames, useTrainableEndgameScenarios } from '../hooks/useEndgameScenarios';
import { useContentReady } from '../hooks/useContentReady';
import {
  externalAnalysisUrl,
  resolvePlatform,
} from '../services/externalAnalysisUrlService';
import {
  EndgameScenario,
  EndgameScenarioWithSeverity,
  isLevelHold,
  isScenarioDue,
} from '../models/endgameScenario';
import { applyScenarioResult } from '../state/drills/applyDrillResult';
import { canPlayOrPremove, useEndgamePlayoutStore } from '../state/endgamePlayoutStore';
import { FINISH_RULES, playoutStartProblem, PRACTICE_HOLD_RULES } from '../chess/adjudication';
import { playSound } from '../lib/sounds';
import { useAuth } from '../auth/useAuth';
import { useDailyQuota } from '../hooks/useDailyQuota';
import { openDailyLimit } from '../state/supporterUnlockStore';
import { DailyLimitBanner } from '../components/supporter/DailyLimitBanner';
import { LockIcon } from '../components/icons/LockIcon';
import { detectTimezone, localDate } from '../services/streakService';
import { recordStreakActivity } from '../services/streakUpdate';
import { startEndgameScenarioVerification } from '../services/endgameScenarioVerifier';
import { BoardPanel } from '../components/BoardPanel';
import { BoardActionBar } from '../components/BoardActionBar';
import { BoardStage } from '../components/BoardStage';
import { useBoardTap } from '../hooks/useBoardTap';
import { BoardActionOverlay, useActionOverlay } from '../components/BoardActionOverlay';
import { FeedbackBadge } from '../components/FeedbackBadge';
import { MasteryDots } from '../components/MasteryDots';
import { MasteryBoxes } from '../components/training/MasteryBoxes';
import { groupByTheme, parseTheme } from '../lib/endgameThemes';
import { endgameName, EndgameThemeDetail, EndgameThemeList, GoalPill } from '../components/endgame/EndgameThemes';
import { practiceOrder } from '../services/practiceEndgames';
import { SlipPreview, usePlayoutHint } from '../components/endgame/PlayoutPanel';
import { SlipSentence, slipPreview, type SlipView } from '../components/endgame/SlipSentence';
import { OpponentPicker, opponentStrength } from '../components/endgame/OpponentPicker';
import { EndgameMenu } from '../components/endgame/EndgameMenu';
import { EndgamesIntroBubble } from '../components/endgame/EndgamesIntroBubble';
import { Skeleton, SkeletonLabel } from '../components/Skeleton';
import { LeftBar } from '../components/training/LeftBar';
import { GameRecord } from '../models/gameRecord';
import { useT, type Translator } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';
import { useDailyPlan } from '../hooks/useDailyPlan';
import { isEndgamesPlanRunState, stepAfter, usePlanStepStart } from '../hooks/usePlanStepStart';
import { startEndgameRecordBackfill } from '../services/endgameRecordBackfill';
import { useEndgameOpponent } from '../hooks/useEndgameOpponent';
import { endgameBotMover, preloadEndgameBot } from '../services/endgameBot';
import { endgamesIntroPending, finishEndgamesIntro } from '../lib/endgamesIntro';
import { track } from '../lib/analytics';

/** A dropped win the engine scores below this (user's view, centipawns) reads "Lost", not "Draw". */
const LOST_AFTER_SLIP_CP = 150;

const DAY_MS = 86_400_000;

/** Review order: the ones you just failed first, then the most overdue. */
function byReviewPriority(a: EndgameScenario, z: EndgameScenario): number {
  return (
    Number(z.lastDrillFailed) - Number(a.lastDrillFailed) ||
    (a.nextDrillAt?.getTime() ?? 0) - (z.nextDrillAt?.getTime() ?? 0)
  );
}

function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** What the finished play-out means for the ladder, shown under the result. */
type ResultNote = { kind: 'tookBack' } | { kind: 'comesBack'; days: number } | { kind: 'practice' };

export function EndgamesRoute() {
  const t = useT();
  const queryClient = useQueryClient();
  const { user, profile, refreshProfile } = useAuth();
  const gamesQuery = useGames();
  const games = gamesQuery.data;

  const scenariosQuery = useTrainableEndgameScenarios();
  const scenarios = scenariosQuery.data;
  // The built-in practice endgames (services/practiceEndgames.ts), same shape.
  const practiceQuery = usePracticeEndgames();
  const practice = practiceQuery.data;
  /** The player's own first, then practice: lookups, the type chips and the daily limit cover both. */
  const all = useMemo<EndgameScenarioWithSeverity[]>(
    () => [...(scenarios ?? []), ...(practice ?? []).map((s) => ({ ...s, severity: null }))],
    [scenarios, practice],
  );

  const gameById = useMemo(() => {
    const m = new Map<string, GameRecord>();
    for (const g of games ?? []) m.set(g.id, g);
    return m;
  }, [games]);

  // The bot across the board: you + 200 by default, or the saved villain.
  // The play-out reads the current pick at each reply.
  const opp = useEndgameOpponent();
  const moverRef = useRef(endgameBotMover(opp.opponent));
  useEffect(() => {
    moverRef.current = endgameBotMover(opp.opponent);
  }, [opp.opponent]);

  // One entry per ending to know, the player's own games first
  // (src/lib/endgameThemes.ts). The open one lives in the URL (?theme=lucena).
  const [searchParams] = useSearchParams();
  const themes = useMemo(
    () =>
      groupByTheme(
        all.filter((s) => !s.practice),
        all.filter((s) => s.practice),
      ),
    [all],
  );
  const openTheme = parseTheme(searchParams.get('theme'));
  // The current play-out came from an ending's lesson ("Now practice it").
  const fromLessonRef = useRef(false);

  const dueScenarios = useMemo(
    // Only endings already played come back for review; new ones wait in the list.
    () => all.filter((s) => s.timesAttempted > 0 && isScenarioDue(s)).sort(byReviewPriority),
    [all],
  );
  // Nothing due: the one that comes back soonest, offered as practice.
  const soonest = useMemo(
    () =>
      dueScenarios.length > 0
        ? null
        : (all.filter((s) => s.timesAttempted > 0 && s.nextDrillAt).sort((a, z) => (a.nextDrillAt?.getTime() ?? 0) - (z.nextDrillAt?.getTime() ?? 0))[0] ?? null),
    [all, dueScenarios.length],
  );
  // "Start" on "Due today": the remaining ids of the review run, null outside one.
  const [reviewQueue, setReviewQueue] = useState<string[] | null>(null);
  // Only a scenario's first finished play-out per visit moves the SR ladder;
  // retries from the slip (or a restart) are practice.
  const playedThisVisit = useRef(new Set<string>());

  // A plan run (the plan card's Endgames step): play what today's step still
  // needs, then move on to the next unfinished step. `target` play-outs,
  // `finished` counts first finishes during the run, `ids` its order.
  const location = useLocation();
  const navigate = useNavigate();
  const plan = useDailyPlan();
  const startStep = usePlanStepStart(plan);
  const [planRun, setPlanRun] = useState<{ target: number; finished: number; ids: string[] } | null>(null);
  const planRunActive = useRef(false);
  planRunActive.current = planRun != null;
  const runDone = planRun != null && planRun.finished >= planRun.target;
  const runNext = runDone ? stepAfter(plan, 'endgames', true) : null;

  // Free players finish playoutsPerDay(level) play-outs a day (dailyLimit.ts).
  // Counted from the scenarios played today plus this visit's, so the limit
  // holds before the list refetches. Retrying the current play-out is free.
  const quota = useDailyQuota();
  const tz = profile?.timezone ?? detectTimezone();
  // A function, not a value: the Space handler's closure must still see this
  // visit's play-outs (playedThisVisit is a ref).
  const isEndgamesLocked = () => {
    if (quota.unlimited || quota.endgames.pending) return false;
    const today = localDate(tz);
    const ids = new Set(
      all.filter((s) => s.lastPlayedAt && localDate(tz, s.lastPlayedAt) === today).map((s) => s.id),
    );
    for (const id of playedThisVisit.current) ids.add(id);
    return ids.size >= quota.endgames.limit;
  };
  const endgamesLocked = isEndgamesLocked();
  const showEndgameLimit = () =>
    openDailyLimit({ kind: 'endgames', limit: quota.endgames.limit, resetsAt: quota.resetsAt });

  // The first play-out ever shows a one-time bubble. The tab itself always
  // opens on the list (2026-12-19).
  const [intro, setIntro] = useState<'pending' | 'showing' | 'done'>(() =>
    endgamesIntroPending(user?.id) ? 'pending' : 'done',
  );
  const showIntro = (): void => {
    finishEndgamesIntro(user?.id);
    setIntro('showing');
  };

  const [selected, setSelected] = useState<EndgameScenario | null>(null);
  // A play-out of a scenario that isn't due yet is practice: its due date when
  // it started (null = due).
  const [earlyUntil, setEarlyUntil] = useState<Date | null>(null);
  const [resultNote, setResultNote] = useState<ResultNote | null>(null);
  // "Move taken back" for a moment after each press (audit 3.13: no feedback on press).
  const [tookBackFlash, setTookBackFlash] = useState(0);
  useEffect(() => {
    if (!tookBackFlash) return;
    const id = window.setTimeout(() => setTookBackFlash(0), 2000);
    return () => window.clearTimeout(id);
  }, [tookBackFlash]);
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState<SlipPreview | null>(null);
  // The failed play-out's sentence: which of its two moves is on the board.
  const [slipView, setSlipView] = useState<SlipView>(null);
  const playout = useEndgamePlayoutStore();
  const hint = usePlayoutHint({
    bestMove: playout.refEval?.bestMove,
    solving: playout.phase === 'solving',
    moveCount: playout.userMovesPlayed,
  });
  const showSlip = (view: SlipView) => {
    setSlipView(view);
    setPreview(view && playout.slip ? slipPreview(playout.slip, view) : null);
  };
  // A new phase (retry, next play-out) puts the play-out's own board back.
  useEffect(() => {
    setSlipView(null);
    setPreview(null);
  }, [playout.phase, selected?.id]);
  const overlay = useActionOverlay(`${selected?.id ?? 'none'}:${playout.phase}`);

  // Leaving the tab abandons any in-flight play-out.
  useEffect(() => () => useEndgamePlayoutStore.getState().reset(), []);
  // Re-check unverified scenarios here too — the user is about to play them.
  // Play-outs use the opponent engine, so this doesn't contend with them.
  useEffect(() => startEndgameScenarioVerification(), []);
  useEffect(() => startEndgameRecordBackfill(), []);
  // Fetch the bot's net while the player looks at the board.
  useEffect(() => {
    if (selected) preloadEndgameBot(opp.opponent);
  }, [selected, opp.opponent]);

  useEffect(() => {
    if (playout.phase === 'passed') playSound('correct');
    else if (playout.phase === 'failed') playSound('incorrect');
  }, [playout.phase]);

  // A move ends the first-visit bubble too.
  useEffect(() => {
    if (intro === 'showing' && playout.history.length > 0) setIntro('done');
  }, [intro, playout.history.length]);

  const begin = (scenario: EndgameScenario) => {
    if (isEndgamesLocked()) {
      showEndgameLimit();
      return;
    }
    if (intro === 'pending') showIntro();
    setSelected(scenario);
    startPlayout(scenario);
  };

  // Puts the scenario on the board. Only begin() (which checks the daily
  // limit) and the restart guard below call it.
  const startPlayout = (scenario: EndgameScenario) => {
    setPaused(false);
    setEarlyUntil(isScenarioDue(scenario) ? null : scenario.nextDrillAt);
    setResultNote(null);
    hint.reset();
    setPreview(null);
    void playout.start({
      startFen: scenario.startFen,
      userColor: scenario.userColor,
      target: scenario.deservedResult,
      sourceGameId: scenario.gameId || null,
      // The Endgames tab plays to the finish against a Play bot; full-strength
      // Stockfish only judges. A take-back makes the play-out practice.
      rules: (scenario.practice && scenario.deservedResult === 'draw') || isLevelHold(scenario) ? PRACTICE_HOLD_RULES : FINISH_RULES,
      allowTakeBack: true,
      opponent: (fens, chess) => moverRef.current(fens, chess),
      onFinish: (r) => {
        const isFirstAttempt = !playedThisVisit.current.has(scenario.id);
        playedThisVisit.current.add(scenario.id);
        if (isFirstAttempt && planRunActive.current) {
          setPlanRun((run) => (run ? { ...run, finished: run.finished + 1 } : run));
        }
        // A finished play-out is training: it keeps the daily streak alive.
        if (profile) {
          void recordStreakActivity({
            currentStreakDays: profile.currentStreakDays,
            longestStreakDays: profile.longestStreakDays,
            lastDrillLocalDate: profile.lastDrillLocalDate,
            timezone: profile.timezone,
            streakFreezes: profile.streakFreezes,
          }).then((next) => {
            if (next?.changed) void refreshProfile();
          });
        }
        const result = applyScenarioResult(scenario, { success: r.success, isFirstAttempt, tookBack: r.tookBack });
        track('endgame_playout_finished', {
          success: r.success,
          first_attempt: isFirstAttempt,
          took_back: r.tookBack,
          practice: Boolean(scenario.practice),
        });
        const days = Math.round(((scenario.nextDrillAt?.getTime() ?? Date.now()) - Date.now()) / DAY_MS);
        setResultNote(
          r.tookBack && r.success
            ? { kind: 'tookBack' }
            : result.outcome.practice
              ? { kind: 'practice' }
              : { kind: 'comesBack', days: Math.max(1, days) },
        );
        void result.write.then(() =>
            queryClient.invalidateQueries({
              queryKey: [scenario.practice ? 'endgamePractice' : 'endgameScenarios'],
              refetchType: 'all',
            }),
          )
          .catch((err) => console.warn('[endgames] failed to save result', err));
      },
    });
  };

  // A selected scenario always has a play-out behind it. The play-out store is
  // shared and reset from outside this render (the unmount cleanup above runs
  // in StrictMode's mount → unmount → mount right after the plan run started a
  // play-out, and the plan run never starts twice), which used to leave the
  // board static: no moves, no hint, a stopped clock. Restart it instead.
  useEffect(() => {
    if (selected && playout.phase === 'idle') startPlayout(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, playout.phase]);

  const retry = (from: 'start' | 'slip') => {
    hint.reset();
    setPreview(null);
    setResultNote(null);
    void playout.retry(from);
  };

  const takeBack = () => {
    hint.reset();
    setPreview(null);
    const before = useEndgamePlayoutStore.getState().history.length;
    playout.takeBack();
    if (useEndgamePlayoutStore.getState().history.length < before) setTookBackFlash((n) => n + 1);
  };

  const backToList = () => {
    // A play-out started from an ending's own page goes back to where the
    // visit began (walkthrough F9): the page that linked here, else the
    // full list. The lesson's "Now practice it" stays on the ending.
    if (selected && openTheme && !fromLessonRef.current) {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else navigate('/endgames', { replace: true });
    }
    fromLessonRef.current = false;
    playout.reset();
    setSelected(null);
    setPreview(null);
    setReviewQueue(null);
    setPlanRun(null);
    if (intro === 'showing') setIntro('done');
  };

  // A plan run starts with a choice (2026-12-20): the list opens, the player
  // picks an ending, and it plays as many of that kind as the step needs.
  const planRunRequested = isEndgamesPlanRunState(location.state);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    if (!planRunRequested) return;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    setChoosing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planRunRequested]);
  const stillNeeded = Math.max(0, plan.endgamesGoal - plan.playoutsToday);

  /** Play `list` in order; as the plan's Endgames step when it still needs some. */
  const run = (list: readonly EndgameScenario[]) => {
    const [first] = list;
    if (!first) return;
    if (isEndgamesLocked()) {
      showEndgameLimit();
      return;
    }
    if (choosing && stillNeeded > 0) {
      const ids = list.slice(0, stillNeeded).map((s) => s.id);
      setPlanRun({ target: stillNeeded, finished: 0, ids });
      planRunActive.current = true;
      setReviewQueue(ids.slice(1));
    }
    setChoosing(false);
    begin(first);
  };

  /** One position of the open ending, then the rest of that kind: the player's own, then practice. */
  const playFrom = (scenario: EndgameScenario) => {
    const entry = themes.find((e) => e.theme === openTheme);
    // Replaying one already played today wouldn't move today's count, and a
    // start the player can't move from never opens by itself.
    const today = localDate(tz);
    const rest = [...(entry?.own ?? []), ...practiceOrder(entry?.practice ?? [])].filter(
      (s) =>
        s.id !== scenario.id &&
        !(s.lastPlayedAt && localDate(tz, s.lastPlayedAt) === today) &&
        !playoutStartProblem(s.startFen, s.userColor),
    );
    run([scenario, ...rest]);
  };

  // "Now practice it" at the end of an ending's lesson: straight onto the board.
  const practiceTheme = parseTheme((location.state as { practice?: string } | null)?.practice);
  useEffect(() => {
    if (!practiceTheme || !practice || scenariosQuery.isPending || quota.endgames.pending) return;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    const position = practice.find((s) => s.practice?.name === practiceTheme);
    if (position) {
      fromLessonRef.current = true;
      begin(position);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceTheme, practice, scenariosQuery.isPending, quota.endgames.pending]);

  const startReview = () => {
    if (!choosing || stillNeeded === 0) setReviewQueue(dueScenarios.slice(1).map((s) => s.id));
    run(dueScenarios);
  };

  // Next scenario of the review run (skipping any that left the list meanwhile).
  const nextDue = () => {
    if (isEndgamesLocked()) {
      backToList();
      showEndgameLimit();
      return;
    }
    const queue = [...(reviewQueue ?? [])];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const next = all.find((s) => s.id === id);
      if (next) {
        setReviewQueue(queue);
        playout.reset();
        begin(next);
        return;
      }
    }
    backToList();
  };
  const hasNextDue = (reviewQueue?.length ?? 0) > 0;

  // Space advances the finished play-out, same as the training shell: retry
  // from the mistake after a fail, back to the list after a pass.
  // preventDefault on keydown also stops a still-focused button from
  // re-activating on the Space keyup.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      const { phase, slip } = useEndgamePlayoutStore.getState();
      if (phase === 'failed') {
        e.preventDefault();
        retry(slip ? 'slip' : 'start');
      } else if (phase === 'passed') {
        e.preventDefault();
        if (hasNextDue) nextDue();
        else if (runNext && runNext !== 'play') startStep(runNext);
        else backToList();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, hasNextDue, runNext]);

  /** The passed play-out's one way on: the next due, the plan's next step, or the list. */
  const goOn = () => {
    if (hasNextDue) nextDue();
    else if (runNext && runNext !== 'play') startStep(runNext);
    else backToList();
  };
  const boardTap = useBoardTap(!!selected && playout.phase === 'passed' && !overlay.enabled, goOn);

  useContentReady('endgames', !gamesQuery.isLoading && !(scenariosQuery.isLoading && !scenarios), !!scenarios && scenariosQuery.isFetching);

  const botName = opp.opponent.bot.name;

  // ---- Play-out view ----
  if (selected) {
    const game = gameById.get(selected.gameId);
    const playing =
      playout.phase === 'solving' || playout.phase === 'judging' || playout.phase === 'thinking';
    const finished = playout.phase === 'passed' || playout.phase === 'failed';
    const live = !finished && playout.phase !== 'unplayable';
    const canTakeBack = playout.allowTakeBack && playing && playout.history.length > 0;
    const target = selected.deservedResult;

    const externalPlatform = resolvePlatform(game?.platform, 'lichess');
    const displayedFen = preview?.fen ?? (playout.fen || selected.startFen);
    const externalAnalysis =
      externalPlatform && displayedFen
        ? externalAnalysisUrl(externalPlatform, displayedFen, { orientation: selected.userColor })
        : null;

    // Moves the player made in this play-out, the last one included. A win
    // goal passes only on checkmate; a draw goal also by rule, resignation or
    // an accepted draw.
    const moves = Math.max(1, playout.history.length);
    const passedDetail =
      playout.terminal === 'checkmate-by-user'
        ? t('eg.result.mateIn', { count: moves })
        : playout.terminal
          ? t('eg.result.drawIn', { count: moves })
          : playout.adjudication === 'resigned'
            ? t('eg.result.resigned', { name: botName })
            : t('eg.result.drawAccepted', { name: botName });
    const passedMessage =
      playout.terminal === 'checkmate-by-user'
        ? t('eg.passed.mate')
        : playout.terminal
          ? t('eg.passed.draw')
          : playout.adjudication === 'resigned'
            ? t('eg.passed.win')
            : t('eg.passed.engineDraw');
    const failedMessage =
      playout.terminal === 'checkmate-by-opponent'
        ? t('eg.failed.mated')
        : playout.terminal === 'stalemate'
          ? t('egDrill.stalemate')
          : playout.terminal === 'draw-rule'
            ? t('eg.failed.drawRule')
          : target === 'win'
            ? t('egDrill.givesUpWin')
            : t('egDrill.givesUpDraw');
    // A failed win names the result it came to: a draw by rule or stalemate,
    // mate against you, or (an eval-judged slip) what the position is now.
    // A failed hold is always a loss.
    const afterSlip = playout.slip?.evalAfterSlip;
    const failedWinIsDraw =
      target === 'win' &&
      playout.terminal !== 'checkmate-by-opponent' &&
      (!!playout.slip?.drawnOut ||
        playout.terminal === 'stalemate' ||
        playout.terminal === 'draw-rule' ||
        afterSlip == null ||
        -afterSlip > -LOST_AFTER_SLIP_CP);
    // After a fail: retry (from the mistake when there is one), else move on —
    // the plan's next step, the next due play-out, or the list.
    const retryLabel = playout.slip ? t('eg.retryMistake') : t('eg.restart');
    const goNext = () => {
      if (runNext) startStep(runNext);
      else if (hasNextDue) nextDue();
      else backToList();
    };

    return (
      <div className="drill-grid grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="drill-col flex min-w-0 flex-col gap-3">
          <div {...boardTap}>
          <BoardStage
            paused={paused}
            overlay={
              (
                overlay.enabled &&
                finished && (
                  <BoardActionOverlay
                    message={playout.phase === 'passed' ? passedMessage : failedMessage}
                    actionLabel={
                      playout.phase === 'passed'
                        ? runNext && runNext !== 'play'
                          ? t(`planRun.go.${runNext}`)
                          : hasNextDue
                            ? t('eg.nextDue')
                            : t('eg.returnToList')
                        : retryLabel
                    }
                    onAction={() => {
                      if (playout.phase === 'passed') {
                        if (runNext && runNext !== 'play') startStep(runNext);
                        else if (hasNextDue) nextDue();
                        else backToList();
                      } else retry(playout.slip ? 'slip' : 'start');
                    }}
                    dismissLabel={t('egDrill.viewBoard')}
                    onDismiss={overlay.dismiss}
                  />
                )
              )
            }
          >
            <BoardPanel
              fen={displayedFen}
              orientation={selected.userColor}
              movableFor={canPlayOrPremove(playout.phase) && !paused ? selected.userColor : null}
              premovable
              premove={playout.premove}
              onPremove={(m) => (m ? playout.queuePremove(m) : playout.clearPremove())}
              lastMove={preview ? preview.lastMove : playout.lastMove}
              shapes={preview?.shapes ?? hint.shapes}
              onMove={(m) => void playout.processMove(m)}
            />
          </BoardStage>
          </div>

          <BoardActionBar
            resetKey={selected.id}
            running={playout.phase === 'solving' && !paused}
            paused={paused}
            onTogglePaused={() => setPaused((p) => !p)}
            showHint={live}
            hintLevel={hint.level}
            hintDisabled={hint.level >= 2 || !playout.refEval || paused || playout.phase !== 'solving'}
            onHint={hint.show}
            countHints
            externalUrl={null}
            onTakeBack={live ? takeBack : undefined}
            takeBackDisabled={!canTakeBack}
          />
        </div>

        <aside className="card drill-panel flex min-w-0 flex-col gap-4 overflow-x-hidden [&_.btn-primary]:mr-[3px] [&_.btn-primary]:mb-[3px]">
          {/* In the side panel, never over the board or above it (audit 4.14: it covered the middle
              of the board; above it, it moved the board when it closed). */}
          {intro === 'showing' && playout.history.length === 0 && playing && <EndgamesIntroBubble onDismiss={() => setIntro('done')} />}
          <header className="flex min-w-0 items-center justify-between gap-3">
            <span className="min-w-0 flex-1 truncate text-base font-bold" data-testid="endgame-title">
              {t(planRun ? 'train.bar.today.endgames' : 'eg.panel.title')}
            </span>
            {planRun && (
              <span className="shrink-0 font-mono text-sm font-bold leading-none tabular-nums" data-testid="endgame-counter">
                {t('train.bar.left', { count: Math.max(0, planRun.target - planRun.finished) })}
              </span>
            )}
            <EndgameMenu
              onBack={backToList}
              externalUrl={externalAnalysis?.url ?? null}
              externalLabel={externalAnalysis?.label}
            />
          </header>

          {planRun && <LeftBar left={Math.max(0, planRun.target - planRun.finished)} total={planRun.target} />}

          <div className="drill-panel-body flex min-w-0 flex-col gap-4">
          {/* Goal and boxes share a row on a phone, so the status stays in view. */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 lg:flex-col lg:items-start lg:gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="endgame-goal">
            <GoalPill target={target} goal />
            <span className={clsx('min-w-0 break-words text-sm text-text-primary', playing && playout.history.length === 0 && 'hidden lg:inline')}>
              {target === 'win' ? t('eg.goal.mateBot', { name: botName }) : t('eg.goal.drawBot', { name: botName })}
            </span>
          </div>

          <MasteryBoxes
            item={selected}
            finished={finished && resultNote?.kind !== 'tookBack'}
            earned={playout.phase === 'passed' && resultNote?.kind === 'comesBack' && selected.cycleNumber > 0}
            practiceDueAt={resultNote?.kind === 'practice' ? earlyUntil : null}
          />
          </div>

          {/* The bot can be changed until the first move. */}
          {playing && playout.history.length === 0 && (
            <OpponentPicker opponent={opp.opponent} defaultOpponent={opp.defaultOpponent} rating={opp.rating} onChange={opp.choose} />
          )}

          {playing && (
            <p className="break-words text-lg font-semibold text-text-primary" role="status" data-testid="playout-status">
              {playout.phase === 'solving' ? t('eg.status.yourMove') : t('eg.status.thinking', { name: botName })}
            </p>
          )}
          {playing && tookBackFlash > 0 && (
            <p className="font-mono text-sm font-bold text-text-primary" role="status" data-testid="playout-tookback-flash">
              {t('eg.tookBackNow')}
            </p>
          )}

          {playout.phase === 'unplayable' && (
            <>
              <FeedbackBadge tone="warning">
                <span data-testid="playout-unplayable">{t('eg.unplayable')}</span>
              </FeedbackBadge>
              {hasNextDue ? (
                <button className="btn-primary" onClick={nextDue}>
                  {t('eg.nextDueLeft', { count: reviewQueue?.length ?? 0 })}
                </button>
              ) : (
                <button className="btn-primary" onClick={backToList}>
                  {t('eg.returnToList')}
                </button>
              )}
            </>
          )}
          {playout.engineError && (
            <FeedbackBadge tone="warning">{t('egDrill.hiccup')}</FeedbackBadge>
          )}

          {finished && (
            <div className="flex min-w-0 flex-col gap-2" data-testid="playout-result">
              <span
                className={clsx(
                  'font-mono text-sm font-bold uppercase',
                  playout.phase === 'passed' ? 'text-correct' : 'text-incorrect',
                )}
                data-testid="playout-verdict"
              >
                {playout.phase === 'passed'
                  ? target === 'win'
                    ? t('eg.result.won')
                    : t('eg.result.held')
                  : failedWinIsDraw
                    ? t('eg.result.draw')
                    : t('eg.result.lost')}
              </span>
              {playout.phase === 'failed' && playout.slip ? (
                <SlipSentence slip={playout.slip} target={target} view={slipView} onView={showSlip} />
              ) : (
                <p className="text-sm text-text-primary" data-testid="playout-detail">
                  {playout.phase === 'passed' ? passedDetail : failedMessage}
                </p>
              )}
              {resultNote?.kind === 'tookBack' && (
                <p className="text-sm text-text-primary" data-testid="playout-tookback">
                  {t('eg.result.tookBack')}
                </p>
              )}
            </div>
          )}
          {playout.phase === 'passed' && runDone && !runNext && plan.allDone && (
            <p className="text-sm font-semibold text-text-primary" data-testid="plan-run-done">
              {t('train.complete.planDone')}
            </p>
          )}
          </div>

          {/* Always the panel's last row, so it never moves with what's above it. */}
          {playout.phase === 'passed' && (
            <>
              {runNext ? (
                <div className="flex shrink-0 flex-col gap-3">
                  <button type="button" className="btn-primary" onClick={() => startStep(runNext)} data-testid="plan-run-go" data-step={runNext}>
                    {t(`planRun.go.${runNext}`)}
                  </button>
                  <Link to="/dashboard" className="self-center text-sm text-text-primary underline underline-offset-2">
                    {t('train.complete.backToDashboard')}
                  </Link>
                </div>
              ) : hasNextDue ? (
                <button className="btn-primary" onClick={nextDue} data-testid="next-due">
                  {t('eg.nextDueLeft', { count: reviewQueue?.length ?? 0 })}
                  <span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
                </button>
              ) : (
                <button className="btn-primary" onClick={backToList}>
                  {t('eg.returnToList')}<span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
                </button>
              )}
            </>
          )}

          {playout.phase === 'failed' && (
            <div className="flex shrink-0 flex-col gap-2">
              <button className="btn-primary" onClick={() => retry(playout.slip ? 'slip' : 'start')} data-testid="playout-retry">
                {retryLabel}<span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
              </button>
              <button className="btn-ghost" onClick={goNext} data-testid="playout-next">
                {t('common.next')}
              </button>
            </div>
          )}
        </aside>
      </div>
    );
  }

  // ---- List view ----
  if (gamesQuery.isLoading || (scenariosQuery.isLoading && !scenarios)) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <SkeletonLabel>{t('skel.endgames')}</SkeletonLabel>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  // "Rook endgame vs temp17", "Lucena position".
  const describe = (s: EndgameScenario): string => {
    const type = endgameName(s, t);
    const game = gameById.get(s.gameId);
    return game ? t('eg.vsOpponent', { type, opponent: game.opponent }) : type;
  };

  const open = openTheme ? themes.find((e) => e.theme === openTheme) : null;
  if (open) {
    return (
      <EndgameThemeDetail
        key={open.theme}
        entry={open}
        entries={themes}
        locked={endgamesLocked}
        opponentOf={(s) => gameById.get(s.gameId)?.opponent ?? null}
        onPlay={playFrom}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="heading-lg">{choosing ? t('eg.choose') : t('nav.endgames')}</h1>
          {choosing && plan.endgamesGoal > 0 && (
            <span className="text-sm text-text-primary" data-testid="endgames-choose-count">
              {t('eg.chooseCount', { done: String(Math.min(plan.playoutsToday, plan.endgamesGoal)), goal: String(plan.endgamesGoal) })}
            </span>
          )}
        </div>
        <OpponentPicker
          opponent={opp.opponent}
          defaultOpponent={opp.defaultOpponent}
          rating={opp.rating}
          onChange={opp.choose}
          className="w-full sm:w-80"
        />
      </div>

      {endgamesLocked && (
        <DailyLimitBanner kind="endgames" limit={quota.endgames.limit} resetsAt={quota.resetsAt} />
      )}

      {(dueScenarios.length > 0 || soonest) && (
        <div className="card flex flex-wrap items-center justify-between gap-3" data-testid="endgames-due">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-base font-bold text-text-primary">
              {t('eg.dueToday', { count: String(dueScenarios.length) })}
            </span>
            {dueScenarios[0] ? (
              <span className="text-sm text-text-primary" data-testid="endgames-due-next">
                {t('eg.dueNext', {
                  what: describe(dueScenarios[0]),
                  name: botName,
                  elo: opponentStrength(opp.opponent.elo, t),
                })}
              </span>
            ) : (
              soonest?.nextDrillAt && (
                <span className="text-sm text-text-primary" data-testid="endgames-due-next">
                  {t('eg.upNext', { what: describe(soonest), date: shortDate(soonest.nextDrillAt) })}
                </span>
              )
            )}
          </div>
          {dueScenarios.length > 0 ? (
            <button type="button" className="btn-primary gap-2" onClick={startReview} data-testid="review-due">
              {endgamesLocked && <LockIcon className="h-4 w-4" />}
              {t('eg.start')}
            </button>
          ) : (
            soonest && (
              <button type="button" className="btn-outline gap-2" onClick={() => begin(soonest)} data-testid="practice-next">
                {endgamesLocked && <LockIcon className="h-4 w-4" />}
                {t('eg.practiceNext')}
              </button>
            )
          )}
        </div>
      )}

      {(!games || games.length === 0) && (
        <div className="card flex flex-col items-start gap-3">
          <p className="text-text-primary">{t('eg.noGames')}</p>
          <Link to="/profile" className="btn-outline">
            {t('eg.connect')}
          </Link>
        </div>
      )}

      <EndgameThemeList entries={themes} />
    </div>
  );
}
