import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useGames } from '../hooks/useGames';
import { useTrainableEndgameScenarios } from '../hooks/useEndgameScenarios';
import { useContentReady } from '../hooks/useContentReady';
import {
  externalAnalysisUrl,
  resolvePlatform,
} from '../services/externalAnalysisUrlService';
import {
  EndgameScenario,
  EndgameScenarioWithSeverity,
  isScenarioDue,
} from '../models/endgameScenario';
import { applyScenarioResult } from '../state/drills/applyDrillResult';
import { snoozeEndgameScenario } from '../services/supabaseService';
import { track } from '../lib/analytics';
import { canPlayOrPremove, useEndgamePlayoutStore } from '../state/endgamePlayoutStore';
import { FINISH_RULES, playoutStartProblem } from '../chess/adjudication';
import { playSound } from '../lib/sounds';
import { useAuth } from '../auth/useAuth';
import { useDailyQuota } from '../hooks/useDailyQuota';
import { openDailyLimit } from '../state/supporterUnlockStore';
import { DailyLimitBanner } from '../components/supporter/DailyLimitBanner';
import { LockIcon } from '../components/icons/LockIcon';
import { HintIcon } from '../components/icons/HintIcon';
import { UndoIcon } from '../components/icons/UndoIcon';
import { detectTimezone, localDate } from '../services/streakService';
import { recordStreakActivity } from '../services/streakUpdate';
import { startEndgameScenarioVerification } from '../services/endgameScenarioVerifier';
import {
  classifyEndgameType,
  ENDGAME_TYPE_LABEL,
  ENDGAME_TYPE_ORDER,
  type EndgameType,
} from '../chess/endgameType';
import { BoardPanel } from '../components/BoardPanel';
import { BoardActionBar } from '../components/BoardActionBar';
import { BoardStage } from '../components/BoardStage';
import { BoardActionOverlay, useActionOverlay } from '../components/BoardActionOverlay';
import { FeedbackBadge } from '../components/FeedbackBadge';
import { MiniBoard } from '../components/MiniBoard';
import {
  SlipReport,
  SlipPreview,
  usePlayoutHint,
  useSlipLineViewer,
} from '../components/endgame/PlayoutPanel';
import { OpponentSelect } from '../components/endgame/OpponentSelect';
import { YourChancesBar } from '../components/endgame/YourChancesBar';
import { EndgameMenu } from '../components/endgame/EndgameMenu';
import { EndgamesIntroBubble } from '../components/endgame/EndgamesIntroBubble';
import { Skeleton, SkeletonLabel } from '../components/Skeleton';
import { GameRecord } from '../models/gameRecord';
import { useT, type Translator } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';
import { useDailyPlan } from '../hooks/useDailyPlan';
import { isEndgamesPlanRunState, stepAfter, usePlanStepStart } from '../hooks/usePlanStepStart';
import { nextStepCopy, PlanHandoff, PlanRunNext } from '../components/insights/PlanRunNext';
import { useEndgameOpponent } from '../hooks/useEndgameOpponent';
import { endgameBotMover, preloadEndgameBot } from '../services/endgameBot';
import { endgamesIntroPending, fewestPieces, finishEndgamesIntro } from '../lib/endgamesIntro';

/** Cards rendered before "Show more" — each card mounts a board. */
const PAGE = 24;
const DAY_MS = 86_400_000;

function parseTypeParam(value: string | null): EndgameType | 'all' {
  return ENDGAME_TYPE_ORDER.find((t) => t === value) ?? 'all';
}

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

/** "Rook endgame": one scenario's type. */
function typeOne(type: EndgameType, t: Translator): string {
  return t(`eg.typeOne.${type}` as MessageKey);
}

/** "Win it" (a dropped win) or "Hold the draw" (a dropped draw); `goal` adds "Goal: ". */
function GoalPill({ target, goal = false }: { target: 'win' | 'draw'; goal?: boolean }) {
  const t = useT();
  const text =
    target === 'win' ? (goal ? t('eg.goal.win') : t('eg.pill.win')) : goal ? t('eg.goal.draw') : t('eg.pill.draw');
  return (
    <span
      className={clsx(
        'inline-flex self-start whitespace-nowrap border-2 px-2 py-0.5 font-mono text-xs font-semibold uppercase tracking-tight',
        target === 'win' ? 'border-correct text-correct' : 'border-gold-dark text-gold-dark',
      )}
      data-testid="endgame-goal-pill"
    >
      {text}
    </span>
  );
}

/** "You were winning here against X on Dec 10, then lost." */
function contextLine(s: EndgameScenario, game: GameRecord | undefined, t: Translator): string | null {
  if (!game) return null;
  const vars = { opponent: game.opponent, date: game.playedAt ? shortDate(game.playedAt) : '' };
  if (!game.playedAt) {
    if (s.deservedResult === 'win') {
      return s.actualResult === 'draw' ? t('eg.ctx.winDrewNoDate', vars) : t('eg.ctx.winLostNoDate', vars);
    }
    return t('eg.ctx.drawLostNoDate', vars);
  }
  if (s.deservedResult === 'win') return s.actualResult === 'draw' ? t('eg.ctx.winDrew', vars) : t('eg.ctx.winLost', vars);
  return t('eg.ctx.drawLost', vars);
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

  // Endgame type lives in the URL (?type=rook) so it survives leaving the tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const typeFilter = parseTypeParam(searchParams.get('type'));
  const setTypeFilter = (type: EndgameType | 'all') =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (type === 'all') next.delete('type');
        else next.set('type', type);
        return next;
      },
      { replace: true },
    );

  const typeById = useMemo(() => {
    const m = new Map<string, EndgameType>();
    for (const s of scenarios ?? []) m.set(s.id, classifyEndgameType(s.startFen));
    return m;
  }, [scenarios]);
  const typeCounts = useMemo(() => {
    const counts = new Map<EndgameType, number>();
    for (const t of typeById.values()) counts.set(t, (counts.get(t) ?? 0) + 1);
    return counts;
  }, [typeById]);
  // Everything below ("Due today", the cards) respects the type filter.
  const typed = useMemo(
    () =>
      (scenarios ?? []).filter((s) => typeFilter === 'all' || typeById.get(s.id) === typeFilter),
    [scenarios, typeFilter, typeById],
  );

  // One grid: by endgame type, worst chances-lost first within each type.
  const cards = useMemo(() => {
    const order = (s: EndgameScenario) => ENDGAME_TYPE_ORDER.indexOf(typeById.get(s.id) ?? 'mixed');
    return [...typed].sort(
      (a: EndgameScenarioWithSeverity, z: EndgameScenarioWithSeverity) =>
        order(a) - order(z) ||
        (z.severity ?? -1) - (a.severity ?? -1) ||
        z.createdAt.getTime() - a.createdAt.getTime(),
    );
  }, [typed, typeById]);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [typeFilter]);

  const dueScenarios = useMemo(
    () => typed.filter((s) => isScenarioDue(s)).sort(byReviewPriority),
    [typed],
  );
  // Nothing due: the one that comes back soonest, offered as practice.
  const soonest = useMemo(
    () =>
      dueScenarios.length > 0
        ? null
        : ([...typed].sort((a, z) => (a.nextDrillAt?.getTime() ?? 0) - (z.nextDrillAt?.getTime() ?? 0))[0] ?? null),
    [typed, dueScenarios.length],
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
      (scenarios ?? []).filter((s) => s.lastPlayedAt && localDate(tz, s.lastPlayedAt) === today).map((s) => s.id),
    );
    for (const id of playedThisVisit.current) ids.add(id);
    return ids.size >= quota.endgames.limit;
  };
  const endgamesLocked = isEndgamesLocked();
  const showEndgameLimit = () =>
    openDailyLimit({ kind: 'endgames', limit: quota.endgames.limit, resetsAt: quota.resetsAt });

  // First visit: the easiest play-out starts by itself under a one-time bubble.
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
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState<SlipPreview | null>(null);
  const playout = useEndgamePlayoutStore();
  const hint = usePlayoutHint({
    bestMove: playout.refEval?.bestMove,
    solving: playout.phase === 'solving',
    moveCount: playout.userMovesPlayed,
  });
  const slipViewer = useSlipLineViewer({
    slip: playout.slip,
    target: selected?.deservedResult ?? 'win',
    userColor: selected?.userColor ?? 'white',
    active: playout.phase === 'failed',
    onPreview: setPreview,
  });
  const overlay = useActionOverlay(`${selected?.id ?? 'none'}:${playout.phase}`);

  // Leaving the tab abandons any in-flight play-out.
  useEffect(() => () => useEndgamePlayoutStore.getState().reset(), []);
  // Re-check unverified scenarios here too — the user is about to play them.
  // Play-outs use the opponent engine, so this doesn't contend with them.
  useEffect(() => startEndgameScenarioVerification(), []);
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
      sourceGameId: scenario.gameId,
      // The Endgames tab plays to the finish against a Play bot; full-strength
      // Stockfish only judges. A take-back makes the play-out practice.
      rules: FINISH_RULES,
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
        const days = Math.round(((scenario.nextDrillAt?.getTime() ?? Date.now()) - Date.now()) / DAY_MS);
        setResultNote(
          r.tookBack && r.success
            ? { kind: 'tookBack' }
            : result.outcome.practice
              ? { kind: 'practice' }
              : { kind: 'comesBack', days: Math.max(1, days) },
        );
        void result.write.then(() =>
            queryClient.invalidateQueries({ queryKey: ['endgameScenarios'], refetchType: 'all' }),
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
    playout.takeBack();
  };

  // Snooze: park the open scenario for a week or a month (mastery untouched),
  // then carry on with the review run or go back to the list.
  const snoozeSelected = async (days: 7 | 30) => {
    if (!selected) return;
    try {
      const until = await snoozeEndgameScenario(selected.id, days);
      if (!until) return;
      selected.nextDrillAt = until;
      track('position_snoozed', { kind: 'endgame_scenario', days });
      void queryClient.invalidateQueries({ queryKey: ['endgameScenarios'], refetchType: 'all' });
      if (hasNextDue) nextDue();
      else backToList();
    } catch (err) {
      console.warn('[endgames] snooze failed', err);
    }
  };

  const backToList = () => {
    playout.reset();
    setSelected(null);
    setPreview(null);
    setReviewQueue(null);
    setPlanRun(null);
    if (intro === 'showing') setIntro('done');
  };

  // Start the plan run once the scenarios and today's count are in: due
  // play-outs first, then the ones due soonest, as many as the step needs.
  // On the first visit the one with the fewest pieces goes first.
  const planRunRequested = isEndgamesPlanRunState(location.state);
  useEffect(() => {
    if (!planRunRequested || !scenarios || plan.scenariosPending) return;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    const need = Math.max(0, plan.endgamesGoal - plan.playoutsToday);
    // Replaying one already played today wouldn't move today's count.
    const today = localDate(tz);
    // A start the user can't move from never opens a plan run.
    const ordered = scenarios
      .filter((sc) => !(sc.lastPlayedAt && localDate(tz, sc.lastPlayedAt) === today))
      .filter((sc) => !playoutStartProblem(sc.startFen, sc.userColor))
      .sort(
      (a, z) => Number(isScenarioDue(z)) - Number(isScenarioDue(a)) || byReviewPriority(a, z),
    );
    const run = ordered.slice(0, need);
    const easiest = intro === 'pending' ? fewestPieces(run, (sc) => sc.startFen) : null;
    if (easiest) {
      run.splice(run.indexOf(easiest), 1);
      run.unshift(easiest);
    }
    const [first, ...rest] = run;
    if (!first) return;
    setPlanRun({ target: need, finished: 0, ids: run.map((sc) => sc.id) });
    planRunActive.current = true;
    setReviewQueue(rest.map((sc) => sc.id));
    if (easiest && !isEndgamesLocked()) showIntro();
    begin(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planRunRequested, scenarios, plan.scenariosPending]);

  // First visit outside a plan run: start the easiest play-out by itself.
  useEffect(() => {
    if (intro !== 'pending' || planRunRequested || selected || !scenarios || quota.endgames.pending) return;
    const playable = scenarios.filter((sc) => !playoutStartProblem(sc.startFen, sc.userColor));
    const easiest = fewestPieces(playable, (sc) => sc.startFen);
    if (!easiest || isEndgamesLocked()) return;
    showIntro();
    begin(easiest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intro, planRunRequested, selected, scenarios, quota.endgames.pending]);

  const startReview = () => {
    const [first, ...rest] = dueScenarios;
    if (!first) return;
    if (isEndgamesLocked()) {
      showEndgameLimit();
      return;
    }
    setReviewQueue(rest.map((s) => s.id));
    begin(first);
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
      const next = scenarios?.find((s) => s.id === id);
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

  useContentReady('endgames', !gamesQuery.isLoading && !(scenariosQuery.isLoading && !scenarios), !!scenarios && scenariosQuery.isFetching);

  const botName = opp.opponent.bot.name;

  // ---- Play-out view ----
  if (selected) {
    const game = gameById.get(selected.gameId);
    const playing =
      playout.phase === 'solving' || playout.phase === 'judging' || playout.phase === 'thinking';
    const finished = playout.phase === 'passed' || playout.phase === 'failed';
    const canTakeBack = playout.allowTakeBack && playing && playout.history.length > 0;
    const target = selected.deservedResult;
    const runAt = planRun ? planRun.ids.indexOf(selected.id) + 1 : 0;

    const externalPlatform = resolvePlatform(game?.platform, 'lichess');
    const displayedFen = preview?.fen ?? (playout.fen || selected.startFen);
    const externalAnalysis =
      externalPlatform && displayedFen
        ? externalAnalysisUrl(externalPlatform, displayedFen, { orientation: selected.userColor })
        : null;

    // Moves the player made in this play-out, the last one included.
    const moves = Math.max(1, playout.history.length);
    const passedDetail =
      playout.terminal === 'checkmate-by-user'
        ? t('eg.result.mateIn', { count: moves })
        : target === 'win'
          ? t('eg.result.resigned', { name: botName })
          : playout.terminal
            ? t('eg.result.drawIn', { count: moves })
            : t('eg.result.drawAccepted', { name: botName });
    const passedMessage =
      playout.terminal === 'checkmate-by-user'
        ? t('eg.passed.mate')
        : target === 'win'
          ? t('eg.passed.win')
          : playout.terminal
            ? t('eg.passed.draw')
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
    const context = contextLine(selected, game, t);
    const hintLabel = hint.level === 0 ? t('board.hint') : hint.level === 1 ? t('board.showMove') : t('board.hintShown');

    return (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6">
        <div className="flex flex-col gap-3">
          <BoardStage
            paused={paused}
            overlay={
              intro === 'showing' && playout.history.length === 0 && playing ? (
                <EndgamesIntroBubble onDismiss={() => setIntro('done')} />
              ) : (
              overlay.enabled &&
              finished &&
              (slipViewer.autoplayActive ? (
                // Let the lines play out visibly first; a tap jumps to the end.
                <button
                  type="button"
                  aria-label={t('egDrill.skipAutoplay')}
                  onClick={slipViewer.skipAutoplay}
                  className="absolute inset-0 z-10 bg-transparent"
                />
              ) : (
                <BoardActionOverlay
                  message={playout.phase === 'passed' ? passedMessage : failedMessage}
                  actionLabel={
                    playout.phase === 'passed'
                      ? runNext && runNext !== 'play'
                        ? nextStepCopy(runNext, plan, t).action
                        : hasNextDue
                        ? t('eg.nextDue')
                        : t('eg.returnToList')
                      : playout.slip
                        ? t('eg.retryMistake')
                        : t('eg.restart')
                  }
                  onAction={() => {
                    if (playout.phase === 'passed') {
                      if (runNext && runNext !== 'play') startStep(runNext);
                      else if (hasNextDue) nextDue();
                      else backToList();
                    } else retry(playout.slip ? 'slip' : 'start');
                  }}
                  dismissLabel={
                    playout.phase === 'failed' && playout.slip
                      ? t('train.reviewLines')
                      : t('egDrill.viewBoard')
                  }
                  onDismiss={overlay.dismiss}
                />
              ))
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

          <BoardActionBar
            resetKey={selected.id}
            running={playout.phase === 'solving' && !paused}
            paused={paused}
            onTogglePaused={() => setPaused((p) => !p)}
            showHint={false}
            hintLevel={hint.level}
            hintDisabled
            onHint={hint.show}
            externalUrl={null}
            onStepLine={slipViewer.stepLine}
          />
        </div>

        <aside className="card flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto [&_.btn-primary]:mr-[3px] [&_.btn-primary]:mb-[3px]">
          <header className="flex items-center justify-between gap-3">
            <span className="font-mono text-sm font-bold tabular-nums" data-testid="endgame-counter">
              {planRun && runAt > 0
                ? t('eg.panel.counter', { at: String(runAt), total: String(Math.max(runAt, planRun.target)) })
                : t('eg.panel.title')}
            </span>
            <EndgameMenu
              onBack={backToList}
              externalUrl={externalAnalysis?.url ?? null}
              externalLabel={externalAnalysis?.label}
              onSnooze={(days) => void snoozeSelected(days)}
            />
          </header>

          <div className="flex flex-wrap items-center gap-2" data-testid="endgame-goal">
            <GoalPill target={target} goal />
            <span className="text-sm text-text-primary">
              {target === 'win' ? t('eg.goal.mateBot', { name: botName }) : t('eg.goal.drawBot', { name: botName })}
            </span>
          </div>

          {playout.phase !== 'passed' && playout.phase !== 'unplayable' && (
            <OpponentSelect opponent={opp.opponent} defaultOpponent={opp.defaultOpponent} onChange={opp.choose} />
          )}

          {!finished && context && (
            <p className="text-sm text-text-primary" data-testid="endgame-context">
              {context}
            </p>
          )}
          {!finished && earlyUntil && (
            <p className="text-xs text-text-primary" data-testid="sr-not-due">
              {t('sr.notDueYet', { date: shortDate(earlyUntil) })}
            </p>
          )}

          {playing && (
            <>
              <p className="text-lg font-semibold text-text-primary" role="status" data-testid="playout-status">
                {playout.phase === 'solving' ? t('eg.status.yourMove') : t('eg.status.thinking', { name: botName })}
              </p>
              <YourChancesBar userCp={playout.refEval?.scoreCp ?? null} resetKey={selected.id} />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-outline inline-flex items-center gap-1.5"
                  onClick={takeBack}
                  disabled={!canTakeBack}
                  data-testid="take-back"
                >
                  <UndoIcon className="h-4 w-4" />
                  {t('board.takeBack')}
                </button>
                <button
                  type="button"
                  className="btn-outline inline-flex items-center gap-1.5"
                  onClick={hint.show}
                  disabled={hint.level >= 2 || !playout.refEval || paused || playout.phase !== 'solving'}
                >
                  <HintIcon className="h-4 w-4" />
                  {hintLabel}
                </button>
              </div>
            </>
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
            <div className="flex flex-col gap-2" data-testid="playout-result">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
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
                    : target === 'win'
                      ? t('eg.result.missed')
                      : t('eg.result.lost')}
                </span>
                <span
                  className={clsx('text-sm text-text-primary', playout.phase === 'passed' && 'font-mono')}
                  data-testid="playout-detail"
                >
                  {playout.phase === 'passed' ? passedDetail : failedMessage}
                </span>
              </p>
              {resultNote?.kind === 'tookBack' && (
                <p className="text-sm text-text-primary" data-testid="playout-tookback">
                  {t('eg.result.tookBack')}
                </p>
              )}
              {resultNote?.kind === 'practice' && earlyUntil && (
                <p className="text-sm text-text-primary" data-testid="sr-practice">
                  {t('sr.practiced', { date: shortDate(earlyUntil) })}
                </p>
              )}
              {resultNote?.kind === 'comesBack' && (
                <p className="text-sm text-text-primary" data-testid="playout-comes-back">
                  {resultNote.days === 1 ? t('eg.result.backTomorrow') : t('eg.result.backIn', { count: resultNote.days })}
                </p>
              )}
            </div>
          )}

          {playout.phase === 'passed' && (
            <>
              {runDone && !runNext && plan.allDone && (
                <p className="text-sm font-semibold text-text-primary" data-testid="plan-run-done">
                  {t('train.complete.planDone')}
                </p>
              )}
              {runNext ? (
                <PlanHandoff plan={plan} step={runNext} onGo={startStep} />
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
            <>
              {playout.slip && (
                <SlipReport
                  slip={playout.slip}
                  target={target}
                  userColor={selected.userColor}
                  logStatus={playout.slipLog}
                  onLog={() => void playout.logSlip()}
                  viewer={slipViewer}
                />
              )}
              {playout.slip && (
                <button className="btn-primary" onClick={() => retry('slip')}>
                  {t('eg.retryMistake')}<span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
                </button>
              )}
              <button className="btn-ghost" onClick={() => retry('start')}>
                {t('eg.restart')}
              </button>
              {hasNextDue && (
                <button className="btn-ghost" onClick={nextDue}>
                  {t('eg.nextDueLeft', { count: reviewQueue?.length ?? 0 })}
                </button>
              )}
              {runNext && <PlanRunNext plan={plan} step={runNext} onGo={startStep} />}
            </>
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

  if (!games || games.length === 0) {
    return (
      <div className="card flex flex-col items-start gap-3 max-w-xl">
        <h1 className="heading-lg">{t('nav.endgames')}</h1>
        <p className="text-text-primary">{t('eg.noGames')}</p>
        <Link to="/profile" className="btn-primary">
          {t('eg.connect')}
        </Link>
      </div>
    );
  }

  // "Rook endgame vs temp17".
  const describe = (s: EndgameScenario): string => {
    const type = typeOne(typeById.get(s.id) ?? 'mixed', t);
    const game = gameById.get(s.gameId);
    return game ? t('eg.vsOpponent', { type, opponent: game.opponent }) : type;
  };
  const total = scenarios?.length ?? 0;

  return (
    <div className="flex max-w-5xl flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="heading-lg">{t('eg.pageTitle')}</h1>
        {total > 0 && (
          <select
            aria-label={t('eg.filterType')}
            className="min-h-11 border-2 border-text-primary bg-surface px-2 font-semibold text-text-primary"
            value={typeFilter}
            onChange={(e) => setTypeFilter(parseTypeParam(e.target.value))}
            data-testid="endgame-type-filter"
          >
            <option value="all">{t('eg.allTypesCount', { count: String(total) })}</option>
            {ENDGAME_TYPE_ORDER.filter((type) => typeCounts.has(type)).map((type) => (
              <option key={type} value={type}>
                {t('eg.typeCount', {
                  type: t.label('endgameType', type, ENDGAME_TYPE_LABEL[type]),
                  count: String(typeCounts.get(type) ?? 0),
                })}
              </option>
            ))}
          </select>
        )}
      </header>

      {endgamesLocked && (
        <DailyLimitBanner kind="endgames" limit={quota.endgames.limit} resetsAt={quota.resetsAt} />
      )}

      {typed.length > 0 && (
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
                  elo: String(opp.opponent.bot.elo),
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

      {total === 0 ? (
        <div className="card max-w-xl">
          <p className="text-text-primary">{t('eg.noneDropped')}</p>
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cards.slice(0, shown).map((s) => {
              const game = gameById.get(s.gameId);
              return (
                <li key={s.id} className="card flex gap-3" data-testid="endgame-card">
                  <MiniBoard
                    fen={s.startFen}
                    orientation={s.userColor}
                    className="w-24 shrink-0 self-start border-2 border-text-primary"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <GoalPill target={s.deservedResult} />
                    <span className="font-semibold text-text-primary">{typeOne(typeById.get(s.id) ?? 'mixed', t)}</span>
                    <span className="text-sm text-text-primary">
                      {game ? t('eg.fromGame', { opponent: game.opponent }) : t('eg.unknownGame')}
                    </span>
                    <button type="button" className="btn-outline mt-auto self-start gap-2" onClick={() => begin(s)}>
                      {endgamesLocked && <LockIcon className="h-4 w-4" />}
                      {t('common.play')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {cards.length > shown && (
            <button type="button" className="btn-outline self-center" onClick={() => setShown((n) => n + PAGE)}>
              {t('vault.showMoreLeft', { count: cards.length - shown })}
            </button>
          )}
        </>
      )}
    </div>
  );
}
