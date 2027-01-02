import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGoldStore } from '../state/goldStore';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { useLocation, useNavigate } from 'react-router-dom';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { authService } from '../services/authService';
import { recordShare } from '../share/recordShare';
import { DRILL_TRIES, flushTrainingWrites, sessionTotalOf, useTrainingStore } from '../state/trainingStore';
import { useDueBlunders } from '../hooks/useDueBlunders';
import { PRACTICE_AHEAD_BATCH, useUpcomingBlunders } from '../hooks/useUpcomingBlunders';
import { BoardStage } from '../components/BoardStage';
import { useBoardTap } from '../hooks/useBoardTap';
import { useActionOverlay } from '../components/BoardActionOverlay';
import { useSyncStore } from '../state/syncStore';
import { BoardPanel } from '../components/BoardPanel';
import { BoardActionBar } from '../components/BoardActionBar';
import { useDrillFeedbackPrefs } from '../hooks/useDrillFeedbackPrefs';
import { useLineAutoplay, type AutoplaySegment } from '../hooks/useLineAutoplay';
import { RefutationCover } from '../components/RefutationCover';
import { useOpeningFocus } from '../hooks/useOpeningFocus';
import { useOpeningTable } from '../hooks/useOpeningTable';
import { planOpeningDrills } from '../lib/openingFocus';
import { sessionOpeningKey } from '../lib/openingPicks';
import { openingFamilyName } from '../components/training/OpeningPicker';
import { fetchGamesByIds, applyContextFilter, filterLabel } from './training/trainingQueue';
import {
  returnLabel,
  continueFocus,
  hasFilter,
  practiceAheadFocus,
  practiceAheadParams,
  returnPathFor,
  type TrainingFocus,
} from './training/trainingFocus';
import { Skeleton } from '../components/Skeleton';
import { TrainingSkeleton } from '../components/training/TrainingSkeleton';
import { EndgameDrillView } from '../components/training/EndgameDrillView';
import { TrainLandingScreen } from '../components/training/TrainLandingScreen';
import { DrillPanel, segmentResults } from '../components/training/DrillPanel';
import { TrainingCompleteScreen } from '../components/training/TrainingCompleteScreen';
import { TrainingDeleteModal } from '../components/training/TrainingDeleteModal';
import { TrainingShareModal } from '../components/training/TrainingShareModal';
import { useShareReferral } from '../hooks/useShareReferral';
import { DRILL_KIND_LABEL, PHASE_LABEL } from '../models/blunder';
import { MOTIF_LABEL } from '../chess/motifs';
import {
  externalAnalysisUrl,
  resolvePlatform,
} from '../services/externalAnalysisUrlService';
import {
  buildPuzzleShareUrl,
  shareOpeningLabelFor,
  sharePlayersLabelFor,
} from '../services/puzzleShareService';
import { playSound } from '../lib/sounds';
import { useT } from '../i18n/useT';
import { useQuotaGuard } from '../hooks/useDailyQuota';
import { CAMPAIGN_PATH, markStopDone } from '../bots/campaign';
import { storyBotById } from '../bots/pathways';
import { detectTimezone, localDate } from '../services/streakService';
import type { QuotaKind } from '../lib/dailyLimit';
import { inShowcase, leadWith, showcaseOrder } from '../lib/showcase';
import { useTrainingTotals } from '../hooks/useTrainingTotals';
import { useTodayTally } from '../hooks/useTrainingActivity';
import { clearPlanResume, peekPlanResume } from '../lib/guestLink';
import { DrillWalkthrough } from '../components/training/DrillWalkthrough';
import { prefetchRoutes } from '../lib/routePrefetch';
import { useContentReady } from '../hooks/useContentReady';
import { useImportProgress } from '../components/onboarding/importProgress';
import { FirstImportScreen } from '../components/training/FirstImportScreen';
import { useRatingFeedbackDefaults } from '../components/OnboardingFeedbackHelp';
import { GuestSignupWall } from '../components/guest/GuestSignupWall';
import { GuestKnightStep } from '../components/guest/GuestKnightStep';
import { KNIGHT_WALL, variantFor, type KnightWallVariant } from '../lib/experiments';
import { knightStepDoneHere } from '../lib/knightStep';
import { useGold } from '../hooks/useGold';
import { guestPositionsUsed, guestPositionsSolved } from '../components/guest/GuestAppShell';
import { firstPositionReady } from '../lib/firstPosition';
import { track } from '../lib/analytics';
import { endGuest, msSinceGuestStart } from '../services/guestService';

/** Which move line the arrow keys step after an attempt. */
type LineTab = 'continuation' | 'refutation' | 'playedRefutation';

/** Opening intro pace, and the pause on the final position before the prompt. */
const INTRO_STEP_MS = 400;
const EMPTY_IDS: string[] = [];
const INTRO_HOLD_MS = 500;

/** Which daily limit a /training focus draws on: opening sessions use the openings one. */
function quotaKindFor(focus: TrainingFocus): QuotaKind {
  return focus.kindFilter === 'opening' ? 'openings' : 'positions';
}

/**
 * /training. A session is one mount of TrainingSession: "Keep training" and
 * "Change focus" flush the finished session's writes, then remount it with the
 * next focus in `location.state`, so the next queue is always fetched fresh
 * (never the pre-session list).
 */
export function TrainingRoute() {
  const [run, setRun] = useState({ n: 0, picker: false });
  const restart = useCallback((picker: boolean) => setRun((r) => ({ n: r.n + 1, picker })), []);
  const location = useLocation();
  const deepLinkId = deepLinkBlunderId(location.search);
  if (deepLinkId) return <TrainingDeepLink blunderId={deepLinkId} />;
  return <TrainingSession key={run.n} forcePicker={run.picker} onRestart={restart} />;
}

/**
 * `/training?b=<blunderId>`: a link to one position (the emails' "your own
 * position" board). Any other query (utm, `ev`) is kept.
 */
function deepLinkBlunderId(search: string): string | null {
  const id = new URLSearchParams(search).get('b');
  return id && /^[A-Za-z0-9-]{1,64}$/.test(id) ? id : null;
}

/** How long a deep link waits for today's counts before starting anyway (the store's cap still applies). */
const DEEP_LINK_QUOTA_WAIT_MS = 4000;

/**
 * Turns `?b=<id>` into the same focus a "drill these positions" button
 * passes in `location.state` (`{ blunderIds: [id] }`, due or not), then drops
 * `b` from the URL. Like every other way into training it asks the daily
 * limit first: a free player who used today's positions gets the daily-limit
 * sheet over the plain /training page instead.
 */
function TrainingDeepLink({ blunderId }: { blunderId: string }) {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const { quota, guard } = useQuotaGuard();
  const [waited, setWaited] = useState(false);
  const done = useRef(false);
  useEffect(() => {
    const id = window.setTimeout(() => setWaited(true), DEEP_LINK_QUOTA_WAIT_MS);
    return () => window.clearTimeout(id);
  }, []);
  const ready = !quota.positions.pending || waited;
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const params = new URLSearchParams(location.search);
    params.delete('b');
    const search = params.toString();
    const focus: TrainingFocus | null = guard('positions') ? { blunderIds: [blunderId] } : null;
    navigate({ pathname: '/training', search: search ? `?${search}` : '' }, { replace: true, state: focus });
  }, [ready, blunderId, guard, location.search, navigate]);
  return <TrainingSkeleton label={t('train.loadingPosition')} />;
}

function TrainingSession({
  forcePicker,
  onRestart,
}: {
  /** Open on the focus picker even when nothing is due ("Change focus"). */
  forcePicker: boolean;
  onRestart: (picker: boolean) => void;
}) {
  const navigate = useNavigate();
  const t = useT();
  const location = useLocation() as { state?: TrainingFocus | null };
  const { profile, refreshProfile, user } = useAuth();
  const shareReferral = useShareReferral();
  const { quota, guard } = useQuotaGuard();
  // A landing guest, or anyone whose first import is still running
  // (2026-12-03): no picker, the session starts on its own once a good first
  // position is in, and positions keep joining it as games are analyzed.
  const isGuest = !!user?.isGuest;
  // The guest knight step before the wall: shown once per visit, then made or put off.
  const [guestKnight, setGuestKnight] = useState<'pending' | 'made' | 'later'>('pending');
  const guestGold = useGold();
  const importProgress = useImportProgress();
  const firstImport = importProgress.firstImport;
  // Lifetime first-attempt positions decide whether the showcase order applies.
  const totals = useTrainingTotals();
  const autoStartRef = useRef(false);
  if (isGuest || (firstImport && totals.data?.positions === 0)) autoStartRef.current = true;
  const autoStart = autoStartRef.current;

  // Each session (a restart remounts this) tallies its own gold.
  useEffect(() => useGoldStore.getState().resetSession(), []);

  const setBlunders = useTrainingStore((s) => s.setBlunders);
  const setContextFilter = useTrainingStore((s) => s.setContextFilter);
  const beginSession = useTrainingStore((s) => s.beginSession);
  const setRevealBeforeSolve = useTrainingStore((s) => s.setRevealBeforeSolve);

  // Mirror the profile preference into the store. Declared before the
  // setBlunders effect below so the first loadCurrentBlunder sees it.
  const revealBeforeSolve = profile?.revealBeforeSolve ?? false;
  useEffect(() => {
    setRevealBeforeSolve(revealBeforeSolve);
  }, [revealBeforeSolve, setRevealBeforeSolve]);

  // A deep link from a dashboard insight card arrives with `location.state`
  // already populated — that skips the landing picker below entirely and
  // behaves exactly as before this screen existed. Otherwise nothing is
  // filtered (and the queue isn't started) until the user picks a focus on
  // the landing screen, which fills `pickedFilter` with the same shape.
  // Just signed up from the guest wall: straight back into the plan's Train
  // step (a plan run), with a "Saved" note — no picker (2026-12-16).
  const [resumed] = useState(() => !isGuest && !location.state && peekPlanResume());
  useEffect(() => {
    if (resumed) clearPlanResume();
  }, [resumed]);
  const [pickedFilter, setPickedFilter] = useState<TrainingFocus | null>(resumed ? { planRun: true } : null);
  const [pickerOpen, setPickerOpen] = useState(forcePicker);
  // The Blunders tab opens straight into today's blunders (2026-12-16 review,
  // item 5); "Choose a focus" opens the picker.
  const filterChosen = !!location.state || pickedFilter !== null || autoStart || !forcePicker;
  const effectiveState: TrainingFocus = pickedFilter ?? location.state ?? {};

  const contextFilter = effectiveState.contextFilter ?? null;
  const phaseFilter = effectiveState.phaseFilter ?? null;
  const motifFilter = effectiveState.motifFilter ?? null;
  const openingFilter = effectiveState.openingFilter ?? null;
  const openingColor = effectiveState.openingColor ?? null;
  const openingLabel = effectiveState.openingLabel ?? null;
  const kindFilter = effectiveState.kindFilter ?? null;
  const focusIds = effectiveState.blunderIds ?? null;
  const focusLabel = effectiveState.focusLabel ?? null;
  const practiceAhead = !!effectiveState.practiceAhead;
  const planRun = !!effectiveState.planRun;
  const campaignStop = effectiveState.campaignStop ?? null;
  const campaignBot = campaignStop ? storyBotById(campaignStop) ?? null : null;
  const planTz = profile?.timezone ?? detectTimezone();
  const openingFocus = useOpeningFocus().focus;
  // The plan's Openings step drills the most-played openings first.
  const openingRun = planRun && kindFilter === 'opening';
  const openingTable = useOpeningTable({ enabled: openingRun });
  const openingTableWaiting = openingRun && openingTable.isPending;
  const leadIds = effectiveState.leadWith ?? EMPTY_IDS;
  const showcase = inShowcase(totals.data?.positions);
  // Drill help defaults from a new player's rating (once per account), as
  // soon as their games are in.
  useRatingFeedbackDefaults(showcase && (importProgress.phase === 'analyzing' || importProgress.phase === 'done'));
  const dueBlunders = useDueBlunders(effectiveState.gameIds, focusIds ?? undefined);
  const dueData = dueBlunders.data;
  // Practice ahead: the drills due next. Also fetched (same key) for the empty
  // state's "Practice ahead" offer, so taking it starts instantly.
  const state = useTrainingStore();
  // The first-drill tutorial spotlights the board and draws the played move (tip 2).
  const walkBoardRef = useRef<HTMLDivElement>(null);
  const [walkArrow, setWalkArrow] = useState<string | null>(null);
  const walkShapes = useMemo<DrawShape[]>(
    () =>
      walkArrow
        ? [...state.shapes, { orig: walkArrow.slice(0, 2) as Key, dest: walkArrow.slice(2, 4) as Key, brush: 'red' }]
        : state.shapes,
    [walkArrow, state.shapes],
  );
  const queueEmpty = state.phase === 'empty' || state.phase === 'complete';
  // A plan run tops its due queue up with practice ahead, so one session
  // covers the whole step: a due queue shorter than the step's goal used to end
  // on a complete screen that offered the same step again (walkthrough F1).
  const topUp = planRun && !practiceAhead && !focusIds;
  const upcoming = useUpcomingBlunders(practiceAheadParams(effectiveState), {
    enabled: practiceAhead || queueEmpty || topUp,
  });
  const sourceQuery = practiceAhead ? upcoming : dueBlunders;
  const sourceData = useMemo(() => {
    if (!topUp) return sourceQuery.data;
    if (!dueBlunders.data || !upcoming.data) return undefined;
    const due = new Set(dueBlunders.data.map((b) => b.id));
    return [...dueBlunders.data, ...upcoming.data.filter((b) => !due.has(b.id))];
  }, [topUp, sourceQuery.data, dueBlunders.data, upcoming.data]);
  const dueIds = useMemo(() => new Set((dueBlunders.data ?? []).map((b) => b.id)), [dueBlunders.data]);
  // With nothing due at all, skip the landing picker: the empty state (with
  // its "Practice ahead") renders directly instead of a flash of the picker.
  // "Change focus" and "Pick a focus" open the picker regardless.
  const dueConfirmedEmpty = dueBlunders.isFetched && (dueData?.length ?? 0) === 0;
  const sessionReady = !pickerOpen && (filterChosen || dueConfirmedEmpty);

  // Restart in place: end and flush this session's writes first, so the next
  // queue is fetched after them, then remount with the next focus.
  const [restarting, setRestarting] = useState(false);
  const restartWith = (next: TrainingFocus | null, picker = false) => {
    setRestarting(true);
    useTrainingStore.getState().reset();
    void flushTrainingWrites().finally(() => {
      navigate('/training', { replace: true, state: next ?? null });
      onRestart(picker);
    });
  };
  const backToPicker = () => restartWith(null, true);
  // "Keep training": the same focus (an openings session stays in openings).
  const keepTraining = () => {
    const next = continueFocus(effectiveState, state.blunders);
    if (!guard(quotaKindFor(next ?? {}))) return;
    if (next) restartWith(next);
    else backToPicker();
  };
  const startPracticeAhead = () => guard(quotaKindFor(effectiveState)) && restartWith(practiceAheadFocus(effectiveState));
  const resetToUnfiltered = () => restartWith({});

  // Context and opening filters both need the blunders' games (the per-blunder
  // game fetch in the store isn't enough for batch filtering); phase doesn't.
  const needsGames = !!contextFilter || !!openingFilter;
  const gameIdsForFilter = useMemo(() => {
    if (!needsGames || !sourceData) return null;
    const ids = new Set<string>();
    for (const b of sourceData) if (b.gameId) ids.add(b.gameId);
    return Array.from(ids);
  }, [needsGames, sourceData]);

  const filterGamesQuery = useQuery({
    queryKey: ['training', 'filterGames', gameIdsForFilter],
    queryFn: () => fetchGamesByIds(gameIdsForFilter ?? []),
    enabled: needsGames && !!gameIdsForFilter,
  });

  const filteredBlunders = useMemo(() => {
    if (!sourceData || openingTableWaiting) return null;
    let list = phaseFilter ? sourceData.filter((b) => b.phase === phaseFilter) : sourceData;
    if (kindFilter) list = list.filter((b) => b.kind === kindFilter);
    // Blunders holds blunders (2026-12-20: openings mixed in made a 15-blunder
    // plan read "1 of 18"). Openings have their own page and plan step.
    else if (isGuest || !focusIds) list = list.filter((b) => b.kind !== 'opening');
    // The Openings step counts distinct drills reviewed today, so a plan run
    // never spends its review on one already reviewed today.
    if (planRun && kindFilter === 'opening') {
      const today = localDate(planTz);
      list = list.filter((b) => !(b.lastDrilledAt && localDate(planTz, b.lastDrilledAt) === today));
      // Openings left out of the plan never show up in it.
      const games = new Map((openingTable.table?.rows ?? []).map((r) => [r.key, r.games]));
      // Due reviews first, then practice ahead, each most-played opening first.
      list = [
        ...planOpeningDrills(list.filter((b) => dueIds.has(b.id)), openingFocus, games),
        ...planOpeningDrills(list.filter((b) => !dueIds.has(b.id)), openingFocus, games),
      ];
    }
    if (motifFilter) list = list.filter((b) => b.motifs.includes(motifFilter));
    if (needsGames) {
      if (!filterGamesQuery.data) return null; // wait for game data
      const games = filterGamesQuery.data;
      if (openingFilter) {
        list = list.filter((b) => {
          const g = b.gameId ? games.get(b.gameId) : undefined;
          if (!g || g.openingFamily !== openingFilter) return false;
          return openingColor ? g.userColor === openingColor : true;
        });
      }
      if (contextFilter) list = applyContextFilter(list, games, contextFilter);
    }
    // A practice-ahead pool may be larger than one batch (client-side filters).
    if (practiceAhead) return list.slice(0, PRACTICE_AHEAD_BATCH);
    // A new player's unfocused queue leads with their biggest, most satisfying
    // swings (src/lib/showcase.ts); everyone else keeps sortDueQueue's order.
    if (showcase && !hasFilter(effectiveState)) list = showcaseOrder(list);
    return leadWith(list, leadIds);
  }, [
    isGuest,
    showcase,
    leadIds,
    sourceData,
    dueIds,
    practiceAhead,
    planRun,
    planTz,
    openingFocus,
    openingTableWaiting,
    openingTable.table,
    focusIds,
    needsGames,
    contextFilter,
    openingFilter,
    openingColor,
    phaseFilter,
    kindFilter,
    motifFilter,
    filterGamesQuery.data,
  ]);

  // While a first import runs, the due list is re-read every few seconds so
  // new positions show up (and join a running session, below).
  const refetchDue = dueBlunders.refetch;
  useEffect(() => {
    if (!firstImport) return;
    const id = window.setInterval(() => void refetchDue(), 4000);
    return () => {
      window.clearInterval(id);
      void refetchDue();
    };
  }, [firstImport, refetchDue]);

  // The first position waits a moment for a big one (src/lib/firstPosition.ts).
  const readyCount = filteredBlunders?.length ?? 0;
  const firstSeenAt = useRef<number | null>(null);
  if (readyCount > 0 && firstSeenAt.current == null) firstSeenAt.current = Date.now();
  const [, tickGate] = useState(0);
  const gateLatched = useRef(false);
  const gateOpen =
    gateLatched.current ||
    !autoStart ||
    firstPositionReady({
      positions: readyCount,
      maxSwing: filteredBlunders?.reduce((m, b) => Math.max(m, b.evalSwing), 0) ?? 0,
      gamesAnalyzed: importProgress.analyzeIndex,
      // Nothing importing (finished, failed, or skipped on a reload): start with what's there.
      importDone: !importProgress.backlogRunning,
      msSinceFirst: firstSeenAt.current == null ? null : Date.now() - firstSeenAt.current,
    });
  if (gateOpen && readyCount > 0) gateLatched.current = true;
  useEffect(() => {
    if (gateOpen || firstSeenAt.current == null) return;
    const id = window.setTimeout(() => tickGate((n) => n + 1), 1000);
    return () => window.clearTimeout(id);
  });

  // The import is over and the last read of the queue found nothing: after a
  // short wait (the read that follows the last game, an import about to start)
  // the screen says so instead of holding an empty board.
  const over =
    autoStart && !importProgress.backlogRunning && readyCount === 0 && dueBlunders.isFetched && !dueBlunders.isFetching;
  const [nothingFound, setNothingFound] = useState(false);
  useEffect(() => {
    if (!over) {
      setNothingFound(false);
      return;
    }
    const id = window.setTimeout(() => setNothingFound(true), 3000);
    return () => window.clearTimeout(id);
  }, [over]);

  // Whichever drill filter is active (only one is set at a time in practice) —
  // drives the filter chip and empty-state copy.
  const focusFilterLabel = focusIds
    ? (focusLabel ?? t('train.selectedPositions'))
    : kindFilter
      ? t('train.kindReviews', { kind: t.label('drillKind', kindFilter, DRILL_KIND_LABEL[kindFilter]) })
      : contextFilter
    ? filterLabel(contextFilter, t)
    : openingFilter
      ? openingLabel ?? openingFilter
      : phaseFilter
        ? t.label('phase', phaseFilter, PHASE_LABEL[phaseFilter])
        : motifFilter
          ? t.label('motif', motifFilter, MOTIF_LABEL[motifFilter])
          : null;
  const activeFilterLabel =
    practiceAhead && focusFilterLabel
      ? t('train.practiceAheadSuffix', { focus: focusFilterLabel })
      : practiceAhead
        ? t('plan.practiceAhead')
        : focusFilterLabel;
  // Where "Back to …" goes for this focus (/openings, /endgames), if anywhere.
  const returnPath = returnPathFor(effectiveState, state.blunders.length > 0 ? state.blunders : (sourceData ?? null));
  // A campaign tactics stop is done once its session ends with a position trained: the duel opens.
  useEffect(() => {
    if (campaignStop && user && state.phase === 'complete' && state.totalAttempted > 0) markStopDone(user.id, campaignStop);
  }, [campaignStop, user, state.phase, state.totalAttempted]);

  useEffect(() => {
    setContextFilter(contextFilter);
  }, [contextFilter, setContextFilter]);

  const [paused, setPaused] = useState(false);
  const overlay = useActionOverlay(`${state.currentIndex}:${state.phase}`);
  useEffect(() => {
    setPaused(false);
  }, [state.currentIndex]);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  // Hide player names in the shared link. Remembered across sessions.
  const [shareAnonymous, setShareAnonymous] = useState(
    () => localStorage.getItem('pc:share-anonymous') === '1',
  );
  useEffect(() => {
    localStorage.setItem('pc:share-anonymous', shareAnonymous ? '1' : '0');
  }, [shareAnonymous]);
  useEffect(() => {
    setConfirmDelete(false);
    setDeleteError(null);
    setShareOpen(false);
    setShareCopied(false);
  }, [state.currentIndex]);

  // Which move line the post-attempt tabs show — and therefore which line the
  // arrow keys step through. Local to the route on purpose (no store churn).
  const [activeTab, setActiveTab] = useState<LineTab>('continuation');
  useEffect(() => {
    setActiveTab(state.phase === 'incorrect' ? 'playedRefutation' : 'continuation');
  }, [state.currentIndex, state.phase]);

  // Result cue. Incorrect feedback with a 'success' tone is the "good enough"
  // alternative-move case, which shouldn't sound like a miss.
  useEffect(() => {
    if (state.phase === 'correct') playSound('correct');
    else if (state.phase === 'incorrect' && state.incorrectFeedback?.tone !== 'success') {
      playSound('incorrect');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.currentIndex]);

  // After a miss the board keeps the wrong move for a beat; with the
  // autoplay pref the opponent's reply follows (why the move fails). The
  // answer never plays here: it shows only in the `revealed` phase.
  const { autoplay: autoplayEnabled } = useDrillFeedbackPrefs();
  const autoplaySegments: AutoplaySegment[] = [
    {
      length: state.playedRefutationMoves.length,
      select: (i) => useTrainingStore.getState().selectPlayedRefutationIndex(i),
      onEnter: () => setActiveTab('playedRefutation'),
    },
  ];
  const {
    active: autoplayActive,
    stop: stopAutoplay,
    skip: skipAutoplay,
  } = useLineAutoplay({
    // A miss slides back on its own (see the effect below), so the old
    // refutation autoplay never runs; the hook stays for stop/skip.
    runKey: null,
    segments: autoplaySegments,
  });

  // A miss (2026-12-16 review, item 3; three tries since review round 2):
  // the wrong move stays on the board with its label for a beat (with the
  // autoplay pref, the opponent's reply too), then the board slides back to
  // the position. Only the first miss counts for SR; the DRILL_TRIES-th miss
  // goes to the revealed answer instead (trainingStore.retry). A "good but
  // not best" nudge slides back the same way, a little slower.
  const slideBackNow = () => {
    const cur = useTrainingStore.getState();
    if (cur.phase === 'incorrect') cur.retry();
  };
  useEffect(() => {
    if (state.phase !== 'incorrect') return;
    const token = state.sequenceToken;
    const real = state.incorrectRequeue;
    const reply = real && autoplayEnabled && state.playedRefutationMoves.length > 1;
    const lastTry = real && state.missStreak >= DRILL_TRIES;
    const live = () => {
      const cur = useTrainingStore.getState();
      return cur.phase === 'incorrect' && cur.sequenceToken === token ? cur : null;
    };
    // A real miss holds on the refutation until you press Try again (Space):
    // the old 1.1-1.7 s slide-back was "too small and too fast" (walkthrough
    // F4). A "good but not best" nudge still slides back by itself.
    const timers = [
      ...(reply ? [window.setTimeout(() => live()?.selectPlayedRefutationIndex(1), 700)] : []),
      // The third miss goes on to the answer by itself: there is no next try.
      ...(!real ? [window.setTimeout(() => live()?.retry(), 1800)] : lastTry ? [window.setTimeout(() => live()?.retry(), reply ? 1700 : 1100)] : []),
    ];
    return () => timers.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.sequenceToken]);

  // Opening drills open by playing the user's game up to the position, then
  // hand the board over with a short beat on the final position.
  const introLength = state.phase === 'introducing' ? (state.openingIntro?.fens.length ?? 0) : 0;
  const introSegments = useMemo<AutoplaySegment[]>(
    () => [
      {
        length: introLength,
        select: (i: number) => {
          const store = useTrainingStore.getState();
          store.setIntroIndex(i);
          if (i !== introLength - 1) return;
          const token = store.sequenceToken;
          window.setTimeout(() => {
            const cur = useTrainingStore.getState();
            if (cur.sequenceToken === token) cur.finishIntro();
          }, INTRO_HOLD_MS);
        },
      },
    ],
    [introLength],
  );
  const { skip: skipIntro } = useLineAutoplay({
    runKey: state.phase === 'introducing' ? `intro:${state.sequenceToken}` : null,
    segments: introSegments,
    stepMs: INTRO_STEP_MS,
  });

  // Free players stop at their plan's limits for the day (dailyLimit.ts): the
  // store skips new goal positions past the Train goal and new opening drills
  // past the openings limit, and ends the session once only those are left.
  // A plan run drills what its step still needs, for supporters too.
  // Wait for today's counts to settle: right after a session (Keep training,
  // the next plan step) they are refetching, and the cached ones would hand
  // out the same limit again.
  const countsFetching =
    useIsFetching({ queryKey: ['training', 'drillsToday'] }) + useIsFetching({ queryKey: ['blunders', 'kind', 'opening'] });
  // A plan run sizes itself from today's counts, so it also needs them to have
  // loaded: a failed fetch would read as nothing done and hand out the whole goal.
  const tally = useTodayTally();
  const capReady =
    !!profile &&
    (!(isGuest || resumed) || !tally.isPending) &&
    !totals.isPending &&
    !quota.positions.pending &&
    !quota.openings.pending &&
    countsFetching === 0 &&
    (!planRun || (quota.positions.known && quota.openings.known));
  // Blunders opens on what today's plan still asks for; once that's done, on
  // everything due. A free player's limit caps both.
  const planSized = planRun || (!hasFilter(effectiveState) && quota.planLeft.positions > 0);
  const dailyCap = planSized ? quota.planLeft.positions : quota.positions.remaining;
  const openingsCap = planRun ? quota.planLeft.openings : quota.openings.remaining;
  // The plan stopped this session, not the limit: more can be trained today.
  const stoppedByPlan = useRef(false);

  useEffect(() => {
    if (restarting || !sessionReady || !filteredBlunders || !capReady || !gateOpen) return;
    // Only initialize the store from the query when we haven't started training yet
    // (loading) or when the queue was empty (waiting for a sync to populate).
    // Don't interrupt an active session (reviewing/solving/correct/incorrect/complete).
    const { phase } = useTrainingStore.getState();
    if (phase === 'loading' || phase === 'empty') {
      useTrainingStore.getState().setRevealBeforeSolve(profile?.revealBeforeSolve ?? false);
      stoppedByPlan.current =
        planSized && (quota.positions.remaining == null || quota.planLeft.positions < quota.positions.remaining);
      useTrainingStore.getState().setDailyCap(dailyCap, openingsCap, tally.data?.correct ?? 0);
      setBlunders(filteredBlunders);
      if (filteredBlunders.length > 0 && profile) {
        void beginSession(profile);
      }
      // One-time milestone for the "Focused Training" achievement — a real
      // picked focus, not the unfiltered "everything" queue.
      const usedAFilter = !!(contextFilter || phaseFilter || motifFilter || openingFilter);
      if (usedAFilter && profile && !profile.usedTrainingFilter) {
        void authService
          .markUsedTrainingFilter(profile.id)
          .then(() => refreshProfile())
          .catch((err) => console.warn('[training] markUsedTrainingFilter failed', err));
      }
    }
    // refreshProfile is intentionally omitted — it's a fresh function identity
    // on every AuthProvider render and is only used inside a fire-and-forget
    // callback here, not something this effect needs to re-run on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    restarting,
    sessionReady,
    filteredBlunders,
    capReady,
    gateOpen,
    dailyCap,
    openingsCap,
    profile,
    setBlunders,
    beginSession,
    contextFilter,
    phaseFilter,
    motifFilter,
    openingFilter,
  ]);

  // Positions found after the session started join it, best first.
  useEffect(() => {
    if (!autoStart || !filteredBlunders || hasFilter(effectiveState)) return;
    useTrainingStore.getState().mergeQueue(filteredBlunders, showcase ? showcaseOrder : undefined);
    // effectiveState is stable for the mount (autoStart sessions are unfiltered).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, filteredBlunders, showcase]);

  // How long a guest waited for its first position (the funnel's key timing).
  const firstReadyTracked = useRef(false);
  useEffect(() => {
    if (!isGuest || firstReadyTracked.current || state.phase !== 'solving') return;
    firstReadyTracked.current = true;
    track('guest_first_position_ready', {
      ms_since_start: msSinceGuestStart(),
      games_analyzed: importProgress.analyzeIndex,
      top_swing: state.blunders[state.currentIndex]?.evalSwing ?? null,
    });
  }, [isGuest, state.phase, state.blunders, state.currentIndex, importProgress.analyzeIndex]);

  // The first drill is on screen: time it, and fetch the next pages' code
  // while they solve (the plan hands off to Openings and Endgames next).
  useContentReady('training', state.phase === 'solving', false);
  const solvedOne = state.goalAttempted > 0;
  useEffect(() => {
    if (solvedOne) prefetchRoutes(['/openings', '/endgames', '/dashboard']);
  }, [solvedOne]);

  const refreshProfileRef = useRef(refreshProfile);
  useEffect(() => {
    refreshProfileRef.current = refreshProfile;
  }, [refreshProfile]);

  useEffect(
    () => () => {
      useTrainingStore.getState().reset();
      void refreshProfileRef.current();
    },
    [],
  );

  const triggerNow = useSyncStore((s) => s.triggerNow);
  const isSyncing = useSyncStore((s) => {
    const busy = (phase: string) =>
      phase === 'fetching' || phase === 'inserting' || phase === 'analyzing';
    return busy(s.providers.lichess.phase) || busy(s.providers.chesscom.phase);
  });
  const hasAccount = !!(profile?.lichessUsername || profile?.chesscomUsername);

  // A premove while the drill line's reply plays (walkthrough F6): it is
  // played the moment the reply lands, if still legal, and dropped otherwise.
  const [premove, setPremove] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => setPremove(null), [state.sequenceToken, state.currentIndex]);
  useEffect(() => {
    if (!premove || state.phase !== 'solving' || state.evaluating || !state.movableFor) return;
    const turn = state.fen.split(' ')[1] === 'w' ? 'white' : 'black';
    if (turn !== state.movableFor) return;
    const m = premove;
    setPremove(null);
    try {
      const legal = new Chess(state.fen).moves({ verbose: true }).some((x) => x.from === m.from && x.to === m.to);
      if (legal) void state.processMove(m);
    } catch {
      /* a bad FEN: drop it */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [premove, state.fen, state.phase, state.evaluating, state.movableFor]);
  useEffect(() => {
    if (state.phase !== 'solving') setPremove(null);
  }, [state.phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (state.phase === 'introducing') skipIntro();
        else if (state.phase === 'reviewing') state.proceedFromReview();
        else if (state.phase === 'correct' || state.phase === 'revealed') state.advance();
        else if (state.phase === 'incorrect') state.retry();
      } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        // Arrows step through the line the user is looking at: the visible
        // tab in the post-attempt phases, the refutation while reviewing.
        const step = e.code === 'ArrowRight' ? 1 : -1;
        const base = e.code === 'ArrowRight' ? -1 : 0;
        if (state.phase === 'reviewing' && state.refutationMoves.length > 0) {
          state.selectRefutationIndex((state.activeRefutationIndex ?? base) + step);
        } else if (state.phase === 'revealed' && state.answerPlayed && state.solutionMoves.length > 0) {
          state.selectSolutionIndex((state.activeSolutionIndex ?? base - 1) + step);
        } else if (state.phase === 'correct' || state.phase === 'incorrect') {
          if (state.phase === 'incorrect') stopAutoplay();
          if (activeTab === 'refutation' && state.refutationMoves.length > 0) {
            state.selectRefutationIndex((state.activeRefutationIndex ?? base) + step);
          } else if (state.phase === 'correct' && state.postCorrectMoves.length > 0) {
            state.selectPostCorrectIndex((state.activePostCorrectIndex ?? base) + step);
          } else if (state.phase === 'incorrect' && state.playedRefutationMoves.length > 0) {
            state.selectPlayedRefutationIndex((state.activePlayedRefutationIndex ?? base) + step);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, activeTab]);

  // Once a position is over, a tap on the board is Next. While the refutation
  // autoplays the tap skips it instead (the cover below).
  const boardTap = useBoardTap(
    !paused && !autoplayActive && (state.phase === 'correct' || (state.phase === 'revealed' && state.answerPlayed)),
    () => state.advance(),
  );

  if (!sessionReady && !restarting) {
    return (
      <TrainLandingScreen
        due={dueData ?? null}
        onPick={(filter: TrainingFocus) => {
          if (!guard(quotaKindFor(filter))) return;
          setPickedFilter(filter);
          setPickerOpen(false);
        }}
      />
    );
  }

  // A first import: the scan screen until a good first position is in.
  const awaitingImport =
    (autoStart && (firstImport || (isGuest && importProgress.phase === 'idle'))) ||
    // A brand-new player whose games are still on their way (the fetch hasn't returned any yet).
    (totals.data?.positions === 0 && importProgress.backlogRunning);
  if (!restarting && !gateOpen && (state.phase === 'loading' || state.phase === 'empty')) {
    return <FirstImportScreen progress={importProgress} nothingFound={nothingFound} />;
  }

  // A guest's free positions are used (or its games ran out): the sign-up wall,
  // after "Make your knight" for the test's knight arm (src/lib/experiments.ts).
  if (isGuest && state.phase === 'complete' && (state.cappedOut || !awaitingImport)) {
    const attempted = guestPositionsUsed(state.dailyCap, state.goalAttempted);
    const variant: KnightWallVariant | undefined = user ? variantFor(KNIGHT_WALL, user.id) : undefined;
    const hasKnight = guestKnight === 'made' || (profile?.avatar != null && !!user && knightStepDoneHere(user.id));
    if (variant === 'knight' && attempted > 0 && guestKnight === 'pending' && !hasKnight) {
      return (
        <>
          <FirstImportScreen progress={importProgress} more />
          <GuestKnightStep positions={attempted} gold={guestGold.data?.balance ?? null} onDone={(made) => setGuestKnight(made ? 'made' : 'later')} />
        </>
      );
    }
    return (
      <>
        <FirstImportScreen progress={importProgress} more />
        <GuestSignupWall
          knight={variant === 'knight' && hasKnight}
          variant={variant}
          attempted={attempted}
          solved={guestPositionsSolved(attempted, state.correctBefore, state.goalCorrect)}
          found={Math.max(0, (dueData?.filter((b) => b.kind !== 'opening').length ?? 0) - state.attemptedBlunderIds.size)}
          analyzing={firstImport}
          final
        />
      </>
    );
  }

  // Ran out while games are still being checked: wait here, it resumes itself.
  if (awaitingImport && (state.phase === 'empty' || (state.phase === 'complete' && !state.cappedOut))) {
    return <FirstImportScreen progress={importProgress} more={state.phase === 'complete'} />;
  }

  if (
    restarting ||
    sourceQuery.isLoading ||
    (needsGames && filterGamesQuery.isLoading) ||
    state.phase === 'loading'
  ) {
    return <TrainingSkeleton label={t('train.loadingPosition')} banner={!!activeFilterLabel} />;
  }

  if (state.phase === 'empty' || (state.phase === 'complete' && state.totalAttempted === 0 && !state.cappedOut)) {
    // What "Practice ahead" would drill for this focus (motif narrows here;
    // opening/situation focuses narrow once the batch is loaded).
    const offer = upcoming.data
      ? motifFilter
        ? upcoming.data.filter((b) => b.motifs.includes(motifFilter))
        : upcoming.data
      : [];
    const canPractice = !practiceAhead && offer.length > 0;
    // Until the practice-ahead lookup answers we can't tell "keep going" from
    // "nothing to drill yet" (it just ran out after a finished focus, too), so
    // show a placeholder instead of the dead-end copy and buttons.
    const offerPending = !practiceAhead && upcoming.isPending;
    const returnBack = returnPath ? (
      <button className={canPractice ? 'btn-outline' : 'btn-primary'} onClick={() => navigate(returnPath)}>
        {returnLabel(returnPath, t)}
      </button>
    ) : null;
    const syncButton = hasAccount ? (
      <button
        className={canPractice || returnBack ? 'btn-outline' : 'btn-primary'}
        disabled={isSyncing || !profile}
        onClick={() => profile && void triggerNow(profile)}
      >
        {isSyncing ? t('plan.play.checking') : t('plan.play.check')}
      </button>
    ) : (
      <button className="btn-outline" onClick={() => navigate('/profile')}>
        {t('train.linkAccount')}
      </button>
    );
    return (
      <div className="max-w-md mx-auto card text-center flex flex-col gap-4" data-testid="training-empty">
        <h1 className="heading-lg">
          {practiceAhead
            ? focusFilterLabel
              ? t('train.empty.nothingComingIn', { focus: focusFilterLabel })
              : t('train.empty.nothingLeft')
            : focusFilterLabel
              ? t('train.empty.nothingDueIn', { focus: focusFilterLabel })
              : t('train.empty.caughtUp')}
        </h1>
        {offerPending ? (
          <div className="flex flex-col gap-4" aria-busy="true" data-testid="training-empty-pending">
            <Skeleton className="h-4 w-3/4 mx-auto" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <p className="text-text-primary text-sm">
            {/* Practice ahead lists every live position that isn't due, so an
                empty practice-ahead queue means this focus has none at all yet. */}
            {canPractice
              ? t('train.empty.keepGoing')
              : hasAccount
                ? t('train.empty.nothingYet')
                : t('train.empty.linkToStart')}
          </p>
        )}
        {!offerPending && canPractice && (
          <button className="btn-primary" onClick={startPracticeAhead} data-testid="practice-ahead">
            {t('plan.practiceAhead')}
          </button>
        )}
        {!offerPending && (
          <>
            {returnBack}
            {focusFilterLabel && !returnPath && !kindFilter && (
              <button className="btn-outline" onClick={resetToUnfiltered}>
                {t('train.empty.everythingDue')}
              </button>
            )}
            {!focusFilterLabel && (
              <button className="btn-outline" onClick={backToPicker}>
                {t('train.empty.pickFocus')}
              </button>
            )}
            {syncButton}
          </>
        )}
      </div>
    );
  }

  if (state.phase === 'complete') {
    return (
      <TrainingCompleteScreen
        totalCorrect={state.totalCorrect}
        totalAttempted={state.totalAttempted}
        results={segmentResults(state)}
        missed={state.sessionLog.filter((ok) => !ok).length}
        boxesUp={state.boxesUp}
        mastered={state.newlyMastered}
        sessionKind={
          kindFilter === 'opening' ||
          (state.blunders.length > 0 && state.blunders.every((b) => b.kind === 'opening'))
            ? 'openings'
            : 'blunders'
        }
        returnLabel={returnPath === CAMPAIGN_PATH ? returnLabel(returnPath, t) : null}
        campaignNext={
          campaignBot
            ? { label: t('campaign.stop.toDuel', { name: campaignBot.name }), go: () => navigate(`/play/${campaignBot.id}`) }
            : null
        }
        onReturn={returnPath ? () => navigate(returnPath) : null}
        onKeepTraining={keepTraining}
        onBackToDashboard={() => navigate('/dashboard')}
        onStartFocus={(focus) => restartWith(focus)}
        sessionFocused={hasFilter(effectiveState)}
        cappedOut={state.cappedOut && !(stoppedByPlan.current && state.cappedKind !== 'openings')}
        cappedKind={state.cappedKind}
        limitResetsAt={quota.resetsAt}
        planRun={planRun}
        runStep={kindFilter === 'opening' ? 'openings' : planRun ? 'train' : null}
        unlimited={quota.unlimited}
        sessionOpening={sessionOpeningKey(state.blunders.filter((b) => state.attemptedBlunderIds.has(b.id)))}
        playedIds={state.attemptedBlunderIds}
      />
    );
  }

  const blunder = state.blunders[state.currentIndex];

  const filterBanner = activeFilterLabel ? (
    <div
      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-none border-2 border-text-primary bg-surface-3 px-3 py-2"
      data-testid="training-focus-banner"
    >
      <span className="font-mono text-xs uppercase tracking-tight text-gold-dark">
        {t('train.banner.positions', { focus: activeFilterLabel, count: sessionTotalOf(state) })}
        {blunder?.kind === 'opening' && blunder.drillData && 'openingFamily' in blunder.drillData && blunder.drillData.openingFamily
          ? ` · ${openingFamilyName(blunder.drillData.openingFamily)}`
          : ''}
      </span>
      <span className="flex items-baseline gap-3">
        {returnPath && (
          <button
            className="font-mono text-xs uppercase tracking-tight text-text-primary hover:text-gold-dark"
            onClick={() => navigate(returnPath)}
          >
            {returnLabel(returnPath, t)}
          </button>
        )}
      </span>
    </div>
  ) : null;

  // Endgame-kind items are played out vs the engine rather than solved as a
  // stored move sequence — the dedicated view drives the board through its
  // play-out store and reports the SR outcome back via completeExternalDrill.
  if (blunder?.kind === 'endgame' && blunder.drillData && 'deservedResult' in blunder.drillData) {
    return (
      <EndgameDrillView
        key={blunder.id}
        blunder={blunder}
        drillData={blunder.drillData}
        showFilterBanner={filterBanner}
      />
    );
  }

  // "Why it loses" misstates missed wins — there the engine line shows the
  // win that was still available, not a losing sequence.
  const refutationLabel =
    state.currentContext?.gameState === 'missedWin' ? t('train.engineLine') : t('train.whyItLoses');
  const triedSan = state.playedRefutationMoves[0]?.san ?? null;

  const sharePlayersLabel = blunder ? sharePlayersLabelFor(blunder, state.game) : null;
  const shareOpeningLabel = shareOpeningLabelFor(state.game);
  const shareUrl = blunder
    ? buildPuzzleShareUrl(blunder, {
        players: sharePlayersLabel,
        opening: shareOpeningLabel,
        anonymous: shareAnonymous,
      }, shareReferral.code)
    : null;

  const onCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 3000);
      // Counts toward the share achievements; fire-and-forget.
      recordShare(true, refreshProfile);
    } catch (err) {
      console.warn('[training] share copy failed', err);
    }
  };

  const externalPlatform = resolvePlatform(state.game?.platform, 'lichess');
  const externalAnalysis =
    externalPlatform && state.fen
      ? externalAnalysisUrl(externalPlatform, state.fen, {
          startFen: blunder?.fen,
          movesFromStart: state.playedMovesFromBlunder,
          orientation: state.orientation,
        })
      : null;

  // Tap equivalents of the ←/→ shortcuts: step the line the user is looking at.
  const stepRefutation = (dir: 1 | -1) =>
    state.selectRefutationIndex((state.activeRefutationIndex ?? (dir === 1 ? -1 : 0)) + dir);
  const stepPostCorrect = (dir: 1 | -1) =>
    state.selectPostCorrectIndex((state.activePostCorrectIndex ?? (dir === 1 ? -1 : 0)) + dir);
  const stepPlayedRefutation = (dir: 1 | -1) => {
    stopAutoplay();
    state.selectPlayedRefutationIndex(
      (state.activePlayedRefutationIndex ?? (dir === 1 ? -1 : 0)) + dir,
    );
  };
  const stepSolution = (dir: 1 | -1) => {
    stopAutoplay();
    state.selectSolutionIndex((state.activeSolutionIndex ?? (dir === 1 ? -2 : -1)) + dir);
  };
  // The line the user is currently looking at (mirrors the ←/→ keyboard handler);
  // surfaced as arrows in the board action bar on mobile.
  const activeLineStep: ((dir: 1 | -1) => void) | null = (() => {
    if (state.phase === 'reviewing' && state.refutationMoves.length > 0) return stepRefutation;
    if (state.phase === 'revealed' && state.answerPlayed && state.solutionMoves.length > 0) return stepSolution;
    if (state.phase === 'correct' || state.phase === 'incorrect') {
      if (activeTab === 'refutation' && state.refutationMoves.length > 0) return stepRefutation;
      if (state.phase === 'correct' && state.postCorrectMoves.length > 0) return stepPostCorrect;
      if (state.phase === 'incorrect' && state.playedRefutationMoves.length > 0)
        return stepPlayedRefutation;
    }
    return null;
  })();

  const sessionTotal = Math.max(1, sessionTotalOf(state));
  return (
    <div className="drill-grid grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6">
      {resumed && (
        <ResumedToast
          done={tally.data?.attempted ?? 0}
          goal={profile?.dailyGoals.positionsPerDay ?? 0}
          solving={state.phase === 'solving'}
        />
      )}
      <div className="drill-col flex flex-col gap-3">
        {state.persistError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 bg-incorrect/10 border-2 border-incorrect/50 text-incorrect rounded-none px-4 py-2 text-sm"
          >
            <span>{state.persistError}</span>
            <button
              type="button"
              onClick={() => state.clearPersistError()}
              className="shrink-0 text-xs underline hover:no-underline"
            >
              {t('common.dismiss')}
            </button>
          </div>
        )}
        {filterBanner && <div data-drill-top className="hidden lg:block">{filterBanner}</div>}
        <DrillWalkthrough
          blunder={blunder}
          opponent={state.game?.opponent ?? null}
          solving={state.phase === 'solving'}
          reveal={state.revealBeforeSolve}
          target={walkBoardRef}
          onArrow={setWalkArrow}
        />
        <div ref={walkBoardRef} {...boardTap}>
        <BoardStage
          paused={paused}
          overlay={
            // The result itself lives off the board (side panel on desktop,
            // the pinned bar on phones) so the final position stays visible.
            // While the refutation autoplays, a tap on the board skips it.
            // A tap during a miss's beat slides the board back at once.
            state.phase === 'incorrect' ? (
              <RefutationCover
                onTap={slideBackNow}
                watching={state.incorrectRequeue && autoplayEnabled && state.playedRefutationMoves.length > 1}
                toAnswer={state.incorrectRequeue && state.missStreak >= DRILL_TRIES}
                testId="drill-slide-back"
              />
            ) : state.phase === 'introducing' ? (
              // A click on the board skips the replay too (walkthrough F5).
              <button
                type="button"
                aria-label={t('train.panel.skipIntro')}
                onClick={skipIntro}
                className="absolute inset-0 z-10 cursor-pointer bg-transparent"
                data-testid="intro-board-skip"
              />
            ) : (
              overlay.enabled &&
              state.phase === 'correct' &&
              autoplayActive && (
                <button
                  type="button"
                  aria-label={t('train.skipRefutation')}
                  onClick={skipAutoplay}
                  className="absolute inset-0 z-10 bg-transparent"
                />
              )
            )
          }
        >
          <BoardPanel
            fen={state.fen}
            orientation={state.orientation}
            premovable={state.phase === 'solving' && blunder?.kind !== 'opening'}
            premove={premove}
            onPremove={setPremove}
            movableFor={
              (state.phase === 'solving' || (state.phase === 'revealed' && !state.answerPlayed)) && !paused
                ? state.movableFor
                : null
            }
            lastMove={state.lastMove}
            shapes={walkShapes}
            onlyMove={state.phase === 'revealed' && !state.answerPlayed ? (state.solutionMoves[0]?.uci ?? null) : null}
            onMove={(m) => (state.phase === 'revealed' ? state.playRevealedAnswer(m) : state.processMove(m))}
          />
        </BoardStage>
        </div>

        <BoardActionBar
          resetKey={state.currentIndex}
          running={state.phase === 'solving' && !state.evaluating && !paused}
          paused={paused}
          onTogglePaused={() => setPaused((p) => !p)}
          showHint={state.phase === 'solving'}
          hintLevel={state.hintLevel}
          hintDisabled={state.hintLevel >= 2 || state.evaluating || paused}
          onHint={() => state.showHint()}
          externalInMenu
          externalUrl={externalAnalysis?.url ?? null}
          externalLabel={externalAnalysis?.label}
          onStepLine={activeLineStep}
        />
      </div>

      <DrillPanel
        state={state}
        today={planSized}
        blunder={blunder}
        showEngineEvals={profile?.showEngineEvals ?? false}
        stepRefutation={stepRefutation}
        stepPostCorrect={stepPostCorrect}
        stepSolution={stepSolution}
        onFocusLine={setActiveTab}
        onSkipIntro={skipIntro}
        paused={paused}
        deleting={deleting}
        externalUrl={externalAnalysis?.url ?? null}
        externalLabel={externalAnalysis?.label}
        exits={
          isGuest
            ? [{ label: t('guest.notYou'), phoneOnly: true, go: () => void endGuest().then(() => navigate('/')) }]
            : [
                ...(returnPath ? [{ label: returnLabel(returnPath, t), phoneOnly: true, go: () => navigate(returnPath) }] : []),
                { label: t('landingTrain.chooseFocus'), phoneOnly: false, go: backToPicker },
              ]
        }
        onShareClick={() => {
          setShareCopied(false);
          setShareOpen(true);
        }}
        onDeleteClick={() => {
          setDeleteError(null);
          setConfirmDelete(true);
        }}
      />

      {confirmDelete && (
        <TrainingDeleteModal
          deleting={deleting}
          deleteError={deleteError}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            setDeleting(true);
            setDeleteError(null);
            try {
              const res = await state.deleteCurrent();
              if (res.ok) {
                setConfirmDelete(false);
              } else {
                setDeleteError(res.error ?? t('train.deleteFailed'));
              }
            } finally {
              setDeleting(false);
            }
          }}
        />
      )}

      {shareOpen && blunder && shareUrl && (
        <TrainingShareModal
          blunder={blunder}
          shareUrl={shareUrl}
          sharePlayersLabel={sharePlayersLabel}
          shareOpeningLabel={shareOpeningLabel}
          shareAnonymous={shareAnonymous}
          setShareAnonymous={setShareAnonymous}
          shareCopied={shareCopied}
          onCopy={() => void onCopyShareLink()}
          onShared={() => recordShare(true, refreshProfile)}
          onClose={() => setShareOpen(false)}
          referralReward={shareReferral.showReward}
        />
      )}
    </div>
  );
}

/**
 * "Saved. 5 of 10 blunders done today. Here's the next one." — once, over
 * the first position after signing up from the guest wall (2026-12-16).
 */
function ResumedToast({ done, goal, solving }: { done: number; goal: number; solving: boolean }) {
  const t = useT();
  const [shownAt, setShownAt] = useState<number | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (solving && shownAt == null) setShownAt(Date.now());
  }, [solving, shownAt]);
  useEffect(() => {
    if (shownAt == null) return;
    const id = window.setTimeout(() => setHidden(true), 6000);
    return () => window.clearTimeout(id);
  }, [shownAt]);
  if (shownAt == null || hidden) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-30 flex justify-center sm:justify-end">
      <div
        role="status"
        className="pointer-events-auto border-2 border-text-primary bg-surface shadow-card px-4 py-3 text-sm text-text-primary max-w-md"
        data-testid="resumed-toast"
      >
        {goal > 0 && done < goal
          ? t('guestWall.resumed', { done: String(done), goal: String(goal) })
          : t('guestWall.resumedSaved')}
      </div>
    </div>
  );
}
