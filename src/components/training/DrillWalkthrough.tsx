import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import { useT } from '../../i18n/useT';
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
 * Three tips over the first drill after onboarding: "This position is from
 * your game against X", "You played Qe6 here. It was a blunder.", "Find a
 * better move for Black." A card at the foot of the screen: it never moves or
 * covers the board's squares' layout, and a move ends it too.
 */
export function DrillWalkthrough({
  blunder,
  opponent,
  solving,
}: {
  blunder: Blunder | null;
  opponent: string | null;
  solving: boolean;
}) {
  const t = useT();
  const [active] = useState(() => walkthroughPending());
  const [tip, setTip] = useState(0);
  const [closed, setClosed] = useState(false);

  // Shown once: the first drill it appears on uses it up.
  useEffect(() => {
    if (active && solving && blunder) finishWalkthrough();
  }, [active, solving, blunder]);
  // A move (the drill leaves `solving`) ends it.
  useEffect(() => {
    if (active && !solving && tip > 0) setClosed(true);
  }, [active, solving, tip]);
  useEffect(() => {
    if (active && solving && blunder && tip === 0) setTip(1);
  }, [active, solving, blunder, tip]);

  if (!active || closed || !blunder || tip === 0 || blunder.kind !== 'tactic') return null;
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

  // Floats over the page's foot: appearing never moves the board.
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-30 flex justify-center pb-[env(safe-area-inset-bottom)]">
    <div
      className="pointer-events-auto flex w-full max-w-md items-center gap-3 border-2 border-text-primary bg-surface px-3 py-2 shadow-card"
      role="status"
      data-testid="drill-walkthrough"
    >
      <span className="font-mono text-xs tabular-nums shrink-0">{tip}/3</span>
      <p className="flex-1 text-sm text-text-primary" data-testid="drill-walkthrough-text">
        {text}
      </p>
      <button
        type="button"
        className="btn-outline h-8 px-3 text-xs shrink-0"
        onClick={() => (tip < 3 ? setTip(tip + 1) : setClosed(true))}
        data-testid="drill-walkthrough-next"
      >
        {tip < 3 ? t('walk.next') : t('walk.gotIt')}
      </button>
    </div>
    </div>
  );
}
