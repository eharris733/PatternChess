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

const STEPS = 3;

/**
 * The first drill after onboarding, as a short tutorial over the page: the
 * screen dims except the board, and a card beside it walks through three
 * tips — "This position is from your game against X", "You played Qe6 here.
 * It was a blunder." (the move drawn as a red arrow on the board), "Find a
 * better move for Black." — then hands the board over. Shown once.
 */
export function DrillWalkthrough({
  blunder,
  opponent,
  solving,
  target,
  onArrow,
}: {
  blunder: Blunder | null;
  opponent: string | null;
  solving: boolean;
  /** The board element the tutorial spotlights. */
  target: RefObject<HTMLElement | null>;
  /** The move to draw on the board for the current tip (the played move on tip 2), or null. */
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

  // Tip 2 shows the move that was played, in red.
  const arrow = visible && tip === 2 && blunder ? blunder.playedMove : null;
  useEffect(() => {
    onArrow(arrow);
  }, [arrow, onArrow]);
  useEffect(() => () => onArrow(null), [onArrow]);

  if (!visible || !blunder) return null;
  const white = blunder.sideToMove === 'w' || blunder.sideToMove === 'white';
  const text =
    tip === 1
      ? opponent
        ? t('walk.game', { opponent })
        : t('walk.gameNoName')
      : tip === 2
        ? t('walk.played', { san: playedSan(blunder.fen, blunder.playedMove) })
        : white
          ? t('walk.findWhite')
          : t('walk.findBlack');

  return (
    <TutorialOverlay
      step={tip}
      steps={STEPS}
      text={text}
      getTarget={() => target.current}
      onNext={() => (tip < STEPS ? setTip(tip + 1) : setClosed(true))}
      onSkip={() => setClosed(true)}
      testId="drill-walkthrough"
    />
  );
}
