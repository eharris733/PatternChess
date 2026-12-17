import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { MoveSequencePanel } from '../MoveSequencePanel';
import { FeedbackBadge } from '../FeedbackBadge';
import { WinningChancesDisplay } from '../WinningChancesDisplay';
import { OpeningVerdictPanel, openingVerdictHeadline } from './OpeningVerdictPanel';
import { OpeningDrillTip } from './OpeningDrillTip';
import { useOpeningDeviations } from '../../hooks/useOpeningDeviations';
import { Chess } from 'chess.js';
import { SessionSegments } from './SessionSegments';
import { shortDate } from './PositionSrState';
import { MobileResultBar } from './MobileResultBar';
import { ShareIcon } from '../icons/ShareIcon';
import { TrashIcon } from '../icons/TrashIcon';
import type { Blunder } from '../../models/blunder';
import { DRILL_TRIES, sessionTotalOf, type TrainingStateShape } from '../../state/trainingStore';
import { useLabel, useT, type Translator } from '../../i18n/useT';
import { drillSide } from '../../state/drills/drillSide';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { classify, MOVE_CLASSIFICATION_LABEL, winningChancesLost } from '../../chess/winningChances';
import { mateInPhrase, moveCost } from '../../chess/formatEval';

/** "4…h6": a move with its number, from the position it was played in. */
export function numberedSan(fen: string, uci: string | null | undefined): string | null {
  if (!uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4, 5) || undefined });
    const n = Number.parseInt(fen.split(' ')[5] ?? '1', 10) || 1;
    return fen.split(' ')[1] === 'b' ? `${n}…${m.san}` : `${n}.${m.san}`;
  } catch {
    return null;
  }
}

/**
 * What a move cost, in words a club player uses: "missed mate in 1", "allows
 * mate in 2", "like losing a rook". Null when it cost less than a pawn.
 * Shown only after the position is solved.
 */
export function costPhrase(evalBefore: number, evalAfter: number, t: Translator): string | null {
  const cost = moveCost(evalBefore, evalAfter);
  if (cost.kind === 'allowsMate') return t('train.cost.allowsMate', { mate: mateInPhrase(cost.moves, t) });
  if (cost.kind === 'missedMate') return t('train.cost.missedMate', { mate: mateInPhrase(cost.moves, t) });
  const cp = cost.cp;
  if (cp >= 800) return t('train.cost.queen');
  if (cp >= 450) return t('train.cost.rook');
  if (cp >= 250) return t('train.cost.piece');
  if (cp >= 80) return t('train.cost.pawn');
  return null;
}

/**
 * Where the session is: the 1-based number of the position on the board, and
 * whether its first try is still to come (it gets the gold segment).
 */
export function drillPosition(
  state: Pick<TrainingStateShape, 'sessionLog' | 'attemptedBlunderIds' | 'blunders' | 'currentIndex'>,
): { at: number; fresh: boolean } {
  const current = state.blunders[state.currentIndex];
  const fresh = !!current && !state.attemptedBlunderIds.has(current.id);
  return { at: state.sessionLog.length + (fresh ? 1 : 0), fresh };
}

interface DrillPanelProps {
  state: TrainingStateShape;
  blunder: Blunder | undefined;
  showEngineEvals: boolean;
  stepRefutation: (dir: 1 | -1) => void;
  stepPostCorrect: (dir: 1 | -1) => void;
  /** Steps the revealed answer's line. */
  stepSolution: (dir: 1 | -1) => void;
  /** Which line the arrow keys step: the one a move was last clicked in. */
  onFocusLine: (line: 'continuation' | 'refutation') => void;
  onSkipIntro: () => void;
  paused: boolean;
  deleting: boolean;
  externalUrl: string | null;
  externalLabel?: string;
  onShareClick: () => void;
  onDeleteClick: () => void;
}

/**
 * The drill's side panel (2026-12-16 review, item 3): "Blunders · 4 of 10"
 * with one segment per position, one prompt, three tries, and after the solve
 * a verdict, the swing, what your game move cost and the two lines. Share,
 * Analyze and Delete sit in the ⋯ menu. A miss never needs a button: the
 * route slides the board back after a beat. Nothing shows the answer before
 * the third miss; then the `revealed` phase shows it with Next.
 */
export function DrillPanel({
  state,
  blunder,
  showEngineEvals,
  stepRefutation,
  stepPostCorrect,
  stepSolution,
  onFocusLine,
  onSkipIntro,
  paused,
  deleting,
  externalUrl,
  externalLabel,
  onShareClick,
  onDeleteClick,
}: DrillPanelProps) {
  const t = useT();
  const label = useLabel();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const openingData =
    blunder?.kind === 'opening' && blunder.drillData && 'theoryMoves' in blunder.drillData ? blunder.drillData : null;
  const isOpening = blunder?.kind === 'opening';
  // How many of the player's games left theory with this move (the /openings exit).
  const deviations = useOpeningDeviations(isOpening);
  const exitGames = (() => {
    if (!isOpening || !blunder) return 1;
    for (const s of deviations.data ?? []) for (const l of s.leaks) if (l.blunderId === blunder.id) return Math.max(1, l.count);
    return 1;
  })();
  const openingPlayed = isOpening && blunder ? numberedSan(blunder.fen, blunder.playedMove) : null;
  // The wrong move just tried, for the "Not book" line.
  const missSan =
    isOpening && blunder && state.phase === 'incorrect' && state.incorrectRequeue
      ? numberedSan(blunder.fen, state.playedMovesFromBlunder[0])
      : null;
  const side = blunder ? drillSide(blunder) : 'white';
  const total = sessionTotalOf(state);
  const { at: rawAt, fresh } = drillPosition(state);
  const at = Math.min(total, rawAt);
  const triesUsed = Math.min(DRILL_TRIES, state.missStreak);

  const gameCost = blunder ? costPhrase(blunder.evalBefore, blunder.evalAfter, t) : null;
  const gameClass = blunder ? classify(winningChancesLost(blunder.evalBefore, blunder.evalAfter)) : null;
  const playedSan = state.livePlayedEval?.san ?? state.postCorrectMoves[0]?.san ?? null;
  const bestUci = blunder?.correctMoves[0]?.move ?? null;
  const playedBest = !!(bestUci && state.playedMovesFromBlunder[0] && state.playedMovesFromBlunder[0].slice(0, 4) === bestUci.slice(0, 4));

  return (
    <aside className="card flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto [&_.btn-primary]:mr-[3px] [&_.btn-primary]:mb-[3px]">
      <header className="flex items-center justify-between gap-3">
        <span className="font-mono text-sm font-bold tabular-nums" data-testid="drill-counter">
          {t(isOpening ? 'train.drill.counterOpenings' : 'train.drill.counterBlunders', {
            at: String(Math.max(1, at)),
            total: String(Math.max(1, total)),
          })}
        </span>
        {blunder && (
          <DrillMenu
            disabled={state.evaluating || paused || deleting}
            externalUrl={externalUrl}
            externalLabel={externalLabel}
            onShare={onShareClick}
            onDelete={onDeleteClick}
          />
        )}
      </header>
      <SessionSegments
        results={state.sessionLog}
        total={total}
        current={fresh && state.phase !== 'complete'}
      />

      <OpeningDrillTip active={isOpening && ['introducing', 'solving', 'incorrect'].includes(state.phase)} />

      {isOpening && (openingData?.openingName || openingData?.openingFamily) && (
        <p className="text-text-primary font-semibold" data-testid="opening-drill-name">
          {openingData.openingName ?? openingData.openingFamily}
        </p>
      )}

      {state.phase === 'introducing' && (
        <>
          <p className="text-text-primary">{t('train.panel.introGame')}</p>
          <button type="button" className="btn-outline self-start" onClick={onSkipIntro} data-testid="skip-intro">
            {t('train.panel.skipIntro')}
            <span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
          </button>
        </>
      )}

      {state.phase === 'reviewing' && blunder && (
        <>
          <p className="text-text-primary">
            {t.rich('train.drill.yourGame', { san: <span className="font-mono font-bold">{state.blunderSan}</span> })}
          </p>
          {state.refutationPairs.length > 0 && (
            <MoveSequencePanel
              pairs={state.refutationPairs}
              onStep={stepRefutation}
              stepArrowsDesktopOnly
              activeKey={state.activeRefutationIndex !== null ? `r${state.activeRefutationIndex}` : null}
              onSelect={(key) => {
                const i = Number.parseInt(key.slice(1), 10);
                if (!Number.isNaN(i)) state.selectRefutationIndex(i);
              }}
            />
          )}
          <button className="btn-primary" onClick={() => state.proceedFromReview()}>
            {t('train.panel.ready')}
            <span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
          </button>
        </>
      )}

      {(state.phase === 'solving' || state.phase === 'incorrect') && blunder && (
        <div className="flex flex-col gap-3">
          <div className="hidden lg:flex items-center gap-2 text-text-primary">
            <span
              className={clsx(
                'w-3 h-3 rounded-full border-2 border-text-primary',
                side === 'white' ? 'bg-surface' : 'bg-black',
              )}
            />
            <span className="font-semibold" data-testid="drill-prompt">
              {side === 'white' ? t('train.panel.whiteToPlay') : t('train.panel.blackToPlay')}
            </span>
            {state.userMovesRequired > 1 && (
              <span className="ml-auto font-mono text-xs tabular-nums text-text-primary">
                {t('train.panel.moveOf', { at: Math.floor(state.drillPly / 2) + 1, total: state.userMovesRequired })}
              </span>
            )}
          </div>
          {!isOpening && state.blunderSan && (
            <p className="text-text-primary" data-testid="drill-your-game">
              {t.rich('train.drill.yourGame', { san: <span className="font-mono font-bold">{state.blunderSan}</span> })}
            </p>
          )}
          {isOpening && openingPlayed && (
            <p className="text-text-primary" data-testid="drill-your-game">
              {t.rich(
                'train.opening.youPlayed',
                { san: <span className="font-mono font-bold">{openingPlayed}</span>, count: exitGames },
                exitGames,
              )}{' '}
              {t('train.opening.findBook')}
            </p>
          )}
          <TriesDots used={triesUsed} />
          {missSan && (
            <p className="text-lg text-text-primary" data-testid="drill-miss">
              <span className="font-mono font-bold">{missSan}</span>
              {' · '}
              <span className="font-semibold text-incorrect">{t('train.opening.notBook')}</span>
            </p>
          )}
          {state.phase === 'incorrect' && state.incorrectFeedback && !missSan && (
            <FeedbackBadge tone={state.incorrectFeedback.tone}>
              <span data-testid="drill-miss">{state.incorrectFeedback.message}</span>
            </FeedbackBadge>
          )}
          {state.phase === 'solving' && state.stepFeedback && (
            <FeedbackBadge tone="success">{state.stepFeedback}</FeedbackBadge>
          )}
          {state.phase === 'solving' && state.hintLevel === 1 && (
            <p className="text-text-primary text-xs">{t('train.panel.hint1')}</p>
          )}
          {state.phase === 'solving' && state.hintLevel === 2 && (
            <p className="text-text-primary text-xs">{t('train.panel.hint2')}</p>
          )}
          {state.evaluating && <FeedbackBadge tone="info">{t('train.panel.analyzing')}</FeedbackBadge>}
        </div>
      )}

      {state.phase === 'revealed' && blunder && (
        <div className="flex flex-col gap-3" data-testid="drill-revealed">
          <TriesDots used={DRILL_TRIES} />
          {!state.answerPlayed ? (
            // The answer is drawn; the player plays it before moving on.
            <>
              <p className="text-lg text-text-primary" data-testid="drill-answer">
                {state.solutionMoves[0] && (
                  <>
                    <span className="font-mono font-bold">{state.solutionMoves[0].san}</span>
                    {' · '}
                  </>
                )}
                <span className="font-semibold">{t('train.drill.answer')}</span>
              </p>
              <p className="text-text-primary" data-testid="drill-play-answer">
                {t('train.drill.playIt')}
              </p>
            </>
          ) : state.openingVerdict ? (
            <OpeningVerdictPanel blunder={blunder} verdict={state.openingVerdict} revealed />
          ) : (
            <>
              <p className="text-lg text-text-primary" data-testid="drill-answer">
                {state.solutionMoves[0] && (
                  <>
                    <span className="font-mono font-bold">{state.solutionMoves[0].san}</span>
                    {' · '}
                  </>
                )}
                <span className="font-semibold">{t('train.drill.answer')}</span>
              </p>
              {/* The line only when there is more than the move itself. */}
              {state.solutionMoves.length > 1 && (
                <LineBlock title={t('train.drill.lineBest')}>
                  <MoveSequencePanel
                    pairs={state.solutionPairs}
                    onStep={stepSolution}
                    stepArrowsDesktopOnly
                    activeKey={
                      state.activeSolutionIndex !== null && state.activeSolutionIndex >= 0
                        ? `r${state.activeSolutionIndex}`
                        : null
                    }
                    onSelect={(key) => {
                      const i = Number.parseInt(key.slice(1), 10);
                      if (!Number.isNaN(i)) state.selectSolutionIndex(i);
                    }}
                  />
                </LineBlock>
              )}
            </>
          )}
          {state.answerPlayed && (
            <button className="btn-primary" onClick={() => state.advance()} data-testid="drill-next">
              {t('common.next')}
              <span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
            </button>
          )}
        </div>
      )}

      {state.phase === 'correct' && blunder && (
        <div className="flex flex-col gap-3" data-testid="drill-solved">
          {state.openingVerdict ? (
            <OpeningVerdictPanel blunder={blunder} verdict={state.openingVerdict} />
          ) : (
            <p className="text-lg text-text-primary" data-testid="drill-verdict">
              {playedSan && <span className="font-mono font-bold">{playedSan}</span>}
              {playedSan && ' · '}
              <span className="font-semibold text-correct">
                {t(playedBest || !state.livePlayedEval ? 'train.drill.best' : 'train.drill.good')}
              </span>
            </p>
          )}
          {state.livePlayedEval && !isOpening && (
            <WinningChancesDisplay
              evalBefore={state.livePlayedEval.before}
              evalAfter={state.livePlayedEval.after}
              mover={side}
              label={playedSan ? t('train.panel.yourMoveSan', { san: playedSan }) : t('train.panel.yourMove')}
              showEngineEvals={showEngineEvals}
            />
          )}
          {!isOpening && state.blunderSan && gameClass && (
            <p className="text-text-primary" data-testid="drill-game-cost">
              {t('train.drill.yourGameLine', { san: state.blunderSan })}
              {' · '}
              {label('moveClass', gameClass, MOVE_CLASSIFICATION_LABEL[gameClass])}
              {gameCost && ` · ${gameCost}`}
            </p>
          )}
          {/* Solved before it was due: practice, so mastery stays put (advanceSr). */}
          {state.practiceDueAt && !isOpening && (
            <p className="text-xs text-text-primary" data-testid="sr-practice">
              {t('sr.practiced', { date: shortDate(state.practiceDueAt) })}
            </p>
          )}
          {!isOpening && (
          <LineBlock title={t('train.drill.lineBest')}>
            {state.postCorrectPairs.length > 0 ? (
              <MoveSequencePanel
                pairs={state.postCorrectPairs}
                onStep={stepPostCorrect}
                stepArrowsDesktopOnly
                activeKey={
                  state.activePostCorrectIndex !== null && state.activePostCorrectIndex >= 0
                    ? `p${state.activePostCorrectIndex}`
                    : null
                }
                onSelect={(key) => {
                  const i = Number.parseInt(key.slice(1), 10);
                  if (Number.isNaN(i)) return;
                  onFocusLine('continuation');
                  state.selectPostCorrectIndex(i);
                }}
              />
            ) : (
              <p className="text-text-primary text-sm">{t('train.panel.calcContinuation')}</p>
            )}
          </LineBlock>
          )}
          {!isOpening && (
            <LineBlock title={t('train.drill.lineGame')}>
              {state.refutationPairs.length > 0 ? (
                <MoveSequencePanel
                  pairs={state.refutationPairs}
                  onStep={stepRefutation}
                  stepArrowsDesktopOnly
                  activeKey={state.activeRefutationIndex !== null ? `r${state.activeRefutationIndex}` : null}
                  onSelect={(key) => {
                    const i = Number.parseInt(key.slice(1), 10);
                    if (Number.isNaN(i)) return;
                    onFocusLine('refutation');
                    state.selectRefutationIndex(i);
                  }}
                />
              ) : (
                <p className="text-text-primary text-sm">{t('train.panel.calculating')}</p>
              )}
            </LineBlock>
          )}
          <button className="btn-primary" onClick={() => state.advance()} data-testid="drill-next">
            {t('common.next')}
            <span className="hidden lg:inline ml-1.5"> {t('train.panel.space')}</span>
          </button>
        </div>
      )}

      {!isDesktop && state.phase === 'correct' && (
        <MobileResultBar
          message={state.openingVerdict ? openingVerdictHeadline(state.openingVerdict, t) : t('train.drill.solved')}
          toneClass={state.openingVerdict?.kind === 'sound' ? 'text-text-primary' : 'text-correct'}
          actionLabel={t('common.next')}
          onAction={() => state.advance()}
        />
      )}
      {!isDesktop && state.phase === 'revealed' && state.answerPlayed && (
        <MobileResultBar
          message={
            state.solutionMoves[0]
              ? `${state.solutionMoves[0].san} · ${t('train.drill.answer')}`
              : t('train.drill.answer')
          }
          toneClass="text-text-primary"
          actionLabel={t('common.next')}
          onAction={() => state.advance()}
        />
      )}
    </aside>
  );
}

function LineBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label">{title}</span>
      {children}
    </div>
  );
}

function TriesDots({ used }: { used: number }) {
  const t = useT();
  return (
    <div
      className="flex items-center gap-1.5"
      role="img"
      aria-label={t('train.drill.triesAria', { used, total: DRILL_TRIES })}
      data-testid="drill-tries"
      data-used={used}
    >
      {Array.from({ length: DRILL_TRIES }, (_, i) => (
        <i
          key={i}
          className={clsx('h-2.5 w-2.5 rounded-full border-2', i < used ? 'border-incorrect bg-incorrect' : 'border-text-primary/40')}
        />
      ))}
    </div>
  );
}

function DrillMenu({
  disabled,
  externalUrl,
  externalLabel,
  onShare,
  onDelete,
}: {
  disabled: boolean;
  externalUrl: string | null;
  externalLabel?: string;
  onShare: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const item = 'flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-text-primary hover:bg-accent/10 disabled:opacity-50';
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex h-8 w-8 items-center justify-center border-2 border-text-primary/30 font-mono text-lg leading-none hover:border-text-primary"
        aria-label={t('train.drill.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="drill-menu"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <circle cx="5" cy="12" r="2" fill="currentColor" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <circle cx="19" cy="12" r="2" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-20 w-52 border-2 border-text-primary bg-surface shadow-card">
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              onShare();
            }}
          >
            <ShareIcon className="h-4 w-4" />
            {t('train.panel.share')}
          </button>
          {externalUrl && (
            <a role="menuitem" className={item} href={externalUrl} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
              {externalLabel ?? t('train.drill.analyze')}
            </a>
          )}
          <button
            type="button"
            role="menuitem"
            className={clsx(item, 'hover:text-incorrect')}
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            data-testid="drill-menu-delete"
          >
            <TrashIcon className="h-4 w-4" />
            {t('train.panel.delete')}
          </button>
        </div>
      )}
    </div>
  );
}
