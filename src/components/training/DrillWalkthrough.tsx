import { useEffect, useState, type RefObject } from 'react';
import { Chess } from 'chess.js';
import { useT } from '../../i18n/useT';
import { TutorialOverlay } from '../TutorialOverlay';
import { finishWalkthrough, walkthroughPending } from '../../lib/drillWalkthrough';
import type { Blunder } from '../../models/blunder';

function playedSan(fen: string, uci: string): string {
  try {
    const chess = new Chess(fen);
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4, 5) || undefined });
    return m?.san ?? uci;
  } catch {
    return uci;
  }
}

/**
 * The first drill after onboarding, as a short tutorial over the page: the
 * screen dims except the board, and a card beside it walks through the tips
 * "This position is from your game against X" and "Find a better move for
 * Black", then spotlights the three tries and the mastery boxes in the panel
 * and hands the board over. With the hint on (`reveal`), a tip
 * between them names the move played and draws it in red. Shown once.
 */
export function DrillWalkthrough({
  blunder,
  opponent,
  solving,
  reveal,
  target,
  onArrow,
}: {
  blunder: Blunder | null;
  opponent: string | null;
  solving: boolean;
  /** The player chose to see the game move before solving. */
  reveal: boolean;
  /** The board element the tutorial spotlights. */
  target: RefObject<HTMLElement | null>;
  /** The move to draw on the board for the current tip (the played move on its tip), or null. */
  onArrow: (uci: string | null) => void;
}) {
  const t = useT();
  const [active] = useState(() => walkthroughPending());
  const [tip, setTip] = useState(0);
  const [closed, setClosed] = useState(false);
  // Shown once: the first drill it appears on uses it up.
  useEffect(() => {
    if (active && solving && blunder) finishWalkthrough();
  }, [active, solving, blunder]);
  useEffect(() => {
    if (active && solving && blunder && tip === 0) setTip(1);
  }, [active, solving, blunder, tip]);

  const visible = active && !closed && !!blunder && tip > 0 && blunder.kind === 'tactic';

  const tips = reveal
    ? (['game', 'played', 'find', 'tries', 'mastery'] as const)
    : (['game', 'find', 'tries', 'mastery'] as const);
  const current = tips[tip - 1];
  // The played move, in red, while its tip shows.
  const arrow = visible && current === 'played' && blunder ? blunder.playedMove : null;
  useEffect(() => {
    onArrow(arrow);
  }, [arrow, onArrow]);
  useEffect(() => () => onArrow(null), [onArrow]);

  if (!visible || !blunder) return null;
  const white = blunder.sideToMove === 'w' || blunder.sideToMove === 'white';
  const text =
    current === 'game'
      ? opponent
        ? t('walk.game', { opponent })
        : t('walk.gameNoName')
      : current === 'played'
        ? t('walk.played', { san: playedSan(blunder.fen, blunder.playedMove) })
        : current === 'tries' || current === 'mastery'
          ? t(`walk.${current}`)
          : white
            ? t('walk.findWhite')
            : t('walk.findBlack');

  return (
    <TutorialOverlay
      step={tip}
      steps={tips.length}
      text={text}
      getTarget={() =>
        current === 'tries' || current === 'mastery'
          ? document.querySelector<HTMLElement>(`[data-testid="drill-${current}"]`)
          : target.current
      }
      onNext={() => (tip < tips.length ? setTip(tip + 1) : setClosed(true))}
      onSkip={() => setClosed(true)}
      testId="drill-walkthrough"
    />
  );
}
