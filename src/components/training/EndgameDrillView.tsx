import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { BoardPanel } from '../BoardPanel';
import { BoardActionBar } from '../BoardActionBar';
import { BoardStage } from '../BoardStage';
import { SideToPlay } from '../SideToPlay';
import { useActionOverlay } from '../BoardActionOverlay';
import { MobileResultBar } from './MobileResultBar';
import { FeedbackBadge } from '../FeedbackBadge';
import { ProgressBar } from '../ProgressBar';
import {
  HeldMeter,
  SlipReport,
  SlipPreview,
  usePlayoutHint,
  useSlipLineViewer,
} from '../endgame/PlayoutPanel';
import { PositionSrState } from './PositionSrState';
import { SnoozeMenu } from './SnoozeMenu';
import { trackTrainingWrite, useTrainingStore } from '../../state/trainingStore';
import { HOLD_MOVES, HOLD_RULES } from '../../chess/adjudication';
import {
  canPlayOrPremove,
  PlayoutResult,
  useEndgamePlayoutStore,
} from '../../state/endgamePlayoutStore';
import { Blunder, EndgameDrillData } from '../../models/blunder';
import { orderedPlayers } from '../../models/gameRecord';
import {
  externalAnalysisUrl,
  resolvePlatform,
} from '../../services/externalAnalysisUrlService';
import { currentT, useT } from '../../i18n/useT';
import { drillSide } from '../../state/drills/drillSide';

function resultFeedback(r: PlayoutResult, target: 'win' | 'draw') {
  const t = currentT();
  if (r.success) {
    if (r.ending === 'adjudicated') {
      return target === 'win' ? t('egDrill.winSecured') : t('egDrill.drawHeldSolid');
    }
    if (r.terminal === 'checkmate-by-user') return t('egDrill.checkmateConverted');
    return t('egDrill.drawAchieved');
  }
  if (r.ending === 'terminal') {
    if (r.terminal === 'checkmate-by-opponent') return t('egDrill.checkmated');
    return target === 'win' ? t('egDrill.stalemate') : t('egDrill.drawSlipped');
  }
  return target === 'win' ? t('egDrill.givesUpWin') : t('egDrill.givesUpDraw');
}

/**
 * Unified-queue drill for endgame-kind items: the user plays the position out
 * against the engine (adjudicated) instead of finding one stored move. Board
 * interaction runs through endgamePlayoutStore; the SR outcome flows back into
 * trainingStore via completeExternalDrill. Before the first move this renders
 * the same board + "X to play" chrome as a tactic drill — the user shouldn't
 * know which kind of test a position is until they engage with it.
 */
export function EndgameDrillView({
  blunder,
  drillData,
  showFilterBanner,
}: {
  blunder: Blunder;
  drillData: EndgameDrillData;
  showFilterBanner?: React.ReactNode;
}) {
  const t = useT();
  const training = useTrainingStore();
  const playout = useEndgamePlayoutStore();
  const [paused, setPaused] = useState(false);
  const [preview, setPreview] = useState<SlipPreview | null>(null);
  const hint = usePlayoutHint({
    bestMove: playout.refEval?.bestMove,
    solving: playout.phase === 'solving',
    moveCount: playout.userMovesPlayed,
    // Revealing the move forfeits the clean first-attempt recall, same as
    // tactics; the level-1 piece highlight is free.
    onRevealMove: () => useTrainingStore.getState().markExternalAttempt(),
  });
  const startedForRef = useRef<string | null>(null);

  const userColor = drillSide(blunder);
  const target = drillData.deservedResult;
  const revealed = playout.userMovesPlayed > 0 || playout.phase === 'passed' || playout.phase === 'failed';

  const slipViewer = useSlipLineViewer({
    slip: playout.slip,
    target,
    userColor,
    active: training.phase === 'incorrect',
    onPreview: setPreview,
  });
  const overlay = useActionOverlay(`${training.currentIndex}:${training.phase}`);

  const passedMessage =
    playout.phase === 'passed' && playout.terminal === 'checkmate-by-user'
      ? t('egDrill.checkmateConverted')
      : target === 'win'
        ? t('egDrill.winHeld')
        : t('egDrill.drawHeld');

  // Play-outs are always blind — skip the optional review step.
  useEffect(() => {
    if (training.phase === 'reviewing') training.proceedFromReview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training.phase]);

  // (Re)start the play-out whenever this item is presented to solve — including
  // when it requeues later in the session after a fail.
  useEffect(() => {
    if (training.phase !== 'solving') return;
    const needsStart =
      startedForRef.current !== blunder.id ||
      playout.phase === 'idle' ||
      playout.phase === 'passed' ||
      playout.phase === 'failed';
    if (!needsStart) return;
    startedForRef.current = blunder.id;
    hint.reset();
    setPreview(null);
    void playout.start({
      startFen: blunder.fen,
      userColor,
      target,
      sourceGameId: blunder.gameId,
      // Queue drills stay short: hold the result for HOLD_MOVES and move on.
      rules: HOLD_RULES,
      onFinish: (r) => {
        useTrainingStore.getState().completeExternalDrill({
          success: r.success,
          feedback: r.success
            ? null
            : { message: resultFeedback(r, target), tone: 'danger' },
        });
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training.phase, blunder.id]);

  const playing =
    playout.phase === 'solving' || playout.phase === 'judging' || playout.phase === 'thinking';
  const settingUp = playout.phase === 'solving' && playout.refPending && playout.lastMove === null;
  const externalPlatform = resolvePlatform(training.game?.platform, 'lichess');
  const externalAnalysis =
    externalPlatform && playout.fen
      ? externalAnalysisUrl(externalPlatform, playout.fen, { orientation: userColor })
      : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6">
      <div className="flex flex-col gap-3">
        {showFilterBanner}
        <BoardStage
          paused={paused}
          overlay={
            // The result sits in the pinned bar (phones) or the panel
            // (desktop), never over the board; a tap skips the autoplay.
            overlay.enabled &&
            (training.phase === 'correct' || training.phase === 'incorrect') &&
            slipViewer.autoplayActive && (
              <button
                type="button"
                aria-label={t('egDrill.skipAutoplay')}
                onClick={slipViewer.skipAutoplay}
                className="absolute inset-0 z-10 bg-transparent"
              />
            )
          }
        >
          <BoardPanel
            fen={preview?.fen ?? (playout.fen || blunder.fen)}
            orientation={userColor}
            movableFor={canPlayOrPremove(playout.phase) && !paused ? userColor : null}
            premovable
            premove={playout.premove}
            onPremove={(m) => (m ? playout.queuePremove(m) : playout.clearPremove())}
            lastMove={preview ? preview.lastMove : playout.lastMove}
            shapes={preview?.shapes ?? hint.shapes}
            onMove={(m) => void playout.processMove(m)}
          />
        </BoardStage>

        <BoardActionBar
          resetKey={training.currentIndex}
          running={playout.phase === 'solving' && !paused}
          paused={paused}
          onTogglePaused={() => setPaused((p) => !p)}
          showHint={playing}
          hintLevel={hint.level}
          hintDisabled={
            hint.level >= 2 || !playout.refEval || paused || playout.phase !== 'solving'
          }
          onHint={hint.show}
          externalUrl={externalAnalysis?.url ?? null}
          externalLabel={externalAnalysis?.label}
          onStepLine={slipViewer.stepLine}
        />
      </div>

      <aside className="card flex flex-col gap-4 sticky top-6 self-start max-h-[calc(100vh-3rem)] overflow-y-auto">
        <header className="flex items-center justify-between">
          <span className="label">
            {training.game
              ? orderedPlayers(training.game.username, training.game.opponent, userColor).reduce((a, b) =>
                  t('train.panel.vs', { a, b }),
                )
              : t('train.panel.training')}
          </span>
          <span className="font-mono text-xs tabular-nums text-gold-dark">
            {`${training.currentIndex + 1}/${training.blunders.length}`}
          </span>
        </header>

        {training.pendingTryAgain && (
          <div className="flex items-center gap-2 rounded-none border-2 border-mistake/50 bg-mistake/15 px-3 py-2">
            <span className="px-2 py-0.5 rounded-none font-mono text-[10px] uppercase tracking-tight bg-mistake/30 text-mistake border-2 border-mistake/60">
              {t('train.panel.retry')}
            </span>
            <span className="text-xs text-text-primary">{t('train.panel.missedLastTime')}</span>
          </div>
        )}

        <PositionSrState
          blunder={blunder}
          showTryAgainLabel={training.pendingTryAgain}
          showNextReview={playing && !revealed}
          practiceDueAt={training.phase === 'correct' || training.phase === 'incorrect' ? training.practiceDueAt : null}
        />

        {playing && <SideToPlay color={userColor} />}

        {revealed && playing && (
          <>
            <FeedbackBadge tone="info">
              {target === 'win'
                ? t('egDrill.convertWin')
                : t('egDrill.holdDraw')}
            </FeedbackBadge>
            <HeldMeter
              heldStreak={playout.heldStreak}
              holdTarget={playout.holdTarget ?? HOLD_MOVES}
              depth={playout.refEval?.depth}
            />
          </>
        )}

        {playout.phase === 'judging' && (
          <FeedbackBadge tone="info">
              {t('egDrill.judging')}
            </FeedbackBadge>
        )}
        {playout.phase === 'thinking' && (
          <FeedbackBadge tone="info">{t('egDrill.opponentThinking')}</FeedbackBadge>
        )}
        {settingUp && <FeedbackBadge tone="info">{t('egDrill.loadingPosition')}</FeedbackBadge>}
        {playout.engineError && (
          <FeedbackBadge tone="warning">{t('egDrill.hiccup')}</FeedbackBadge>
        )}
        {playout.phase === 'unplayable' && training.phase === 'solving' && (
          <>
            <FeedbackBadge tone="warning">
              <span data-testid="playout-unplayable">{t('eg.unplayable')}</span>
            </FeedbackBadge>
            <button className="btn-primary" onClick={() => training.skipCurrent()}>
              {t('common.next')}
            </button>
          </>
        )}
        {hint.level === 1 && playing && (
          <p className="text-text-primary text-xs">{t('train.panel.hint1')}</p>
        )}
        {hint.level === 2 && playing && (
          <p className="text-text-primary text-xs">{t('train.panel.hint2')}</p>
        )}

        {training.phase === 'correct' && (
          <>
            <FeedbackBadge tone="success">{passedMessage}</FeedbackBadge>
            <p className="text-text-primary text-sm">
              {drillData.deservedResult === 'win' ? t('egDrill.keptWin') : t('egDrill.keptDraw')}
            </p>
            <button className="btn-primary mt-auto" onClick={() => training.advance()}>
              {t('common.next')}<span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
            </button>
          </>
        )}

        {training.phase === 'incorrect' && (
          <>
            {training.incorrectFeedback && (
              <FeedbackBadge tone={training.incorrectFeedback.tone}>
                {training.incorrectFeedback.message}
              </FeedbackBadge>
            )}
            {playout.slip && (
              <SlipReport
                slip={playout.slip}
                target={target}
                userColor={userColor}
                logStatus={playout.slipLog}
                onLog={() => trackTrainingWrite(playout.logSlip())}
                viewer={slipViewer}
              />
            )}
            <div className="mt-auto flex gap-2">
              <button type="button" className="btn-outline flex-1" onClick={() => training.retry()} data-testid="drill-try-again">
                {t('common.tryAgain')}
              </button>
              <button type="button" className="btn-primary flex-1" onClick={() => training.requeueAndAdvance()} data-testid="drill-next">
                {t('common.next')}<span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
              </button>
            </div>
            <p className="text-text-primary text-xs text-center -mt-1">
              {t('train.panel.comesBack')}
            </p>
          </>
        )}

        <div className="mt-auto pt-2 flex flex-col gap-3">
          <ProgressBar
            current={Math.round(
              training.totalAttempted > 0
                ? (training.totalCorrect / training.totalAttempted) * 100
                : 0,
            )}
            total={100}
            label={t('train.panel.recallRate')}
          />
          <SnoozeMenu onSnooze={(days) => training.snoozeCurrent(days)} disabled={training.evaluating} />
        </div>
      </aside>

      {overlay.enabled && (training.phase === 'correct' || training.phase === 'incorrect') && (
        <MobileResultBar
          message={
            training.phase === 'correct'
              ? passedMessage
              : training.incorrectFeedback?.message ?? t('egDrill.failed')
          }
          toneClass={training.phase === 'correct' ? 'text-correct' : 'text-incorrect'}
          actionLabel={t('common.next')}
          onAction={() =>
            training.phase === 'correct' ? training.advance() : training.requeueAndAdvance()
          }
          secondaryLabel={training.phase === 'incorrect' ? t('common.tryAgain') : undefined}
          onSecondary={() => training.retry()}
        />
      )}
    </div>
  );
}
