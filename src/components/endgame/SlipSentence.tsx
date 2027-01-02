import { useEffect } from 'react';
import clsx from 'clsx';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import { isUciMove, parseUciMove, toKey } from '../../chess/moveUtils';
import type { PlayoutSlip } from '../../state/endgamePlayoutStore';
import type { SlipPreview } from './PlayoutPanel';
import { useT } from '../../i18n/useT';

/** Which move of the slip sentence is on the board (null = the play-out's own board). */
export type SlipView = 'played' | 'best' | null;

/**
 * The board for a clicked move: the played move with the engine's reply as a
 * red arrow, or the position before it with the move that kept the result as
 * a green arrow.
 */
export function slipPreview(slip: PlayoutSlip, view: 'played' | 'best'): SlipPreview | null {
  try {
    if (view === 'best') {
      if (!isUciMove(slip.bestUci)) return null;
      const m = parseUciMove(slip.bestUci);
      return {
        fen: slip.fenBefore,
        lastMove: null,
        shapes: [{ orig: toKey(m.from), dest: toKey(m.to), brush: 'green' }],
      };
    }
    const chess = new Chess(slip.fenBefore);
    const played = parseUciMove(slip.playedUci);
    chess.move({ from: played.from, to: played.to, promotion: played.promotion });
    const reply = slip.refutationPv[0];
    const shapes: DrawShape[] = [];
    if (isUciMove(reply)) {
      const r = parseUciMove(reply);
      // Only draw a reply that is legal here (a stale PV draws nothing).
      if (chess.moves({ verbose: true }).some((mv) => mv.from === r.from && mv.to === r.to)) {
        shapes.push({ orig: toKey(r.from), dest: toKey(r.to), brush: 'red' });
      }
    }
    return { fen: chess.fen(), lastMove: [played.from, played.to], shapes };
  } catch {
    return null;
  }
}

/**
 * The failed play-out in one sentence: "Rgg8 gives up the draw. Rb5 holds."
 * Each move is a toggle that shows it on the board; a second click, or a
 * click anywhere else, returns to the play-out's board.
 */
export function SlipSentence({
  slip,
  target,
  view,
  onView,
}: {
  slip: PlayoutSlip;
  target: 'win' | 'draw';
  view: SlipView;
  onView: (view: SlipView) => void;
}) {
  const t = useT();

  useEffect(() => {
    if (!view) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest('[data-slip-move]')) onView(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [view, onView]);

  const move = (kind: 'played' | 'best', san: string) => (
    <button
      type="button"
      data-slip-move
      data-testid={`slip-${kind}`}
      aria-pressed={view === kind}
      onClick={() => onView(view === kind ? null : kind)}
      className={clsx(
        'px-0.5 font-mono font-bold underline decoration-2 underline-offset-4',
        kind === 'played' ? 'text-incorrect' : 'text-correct',
        view === kind && 'bg-text-primary/10',
      )}
    >
      {san}
    </button>
  );

  const played = move('played', slip.playedSan ?? slip.playedUci);
  const best = slip.bestSan ? move('best', slip.bestSan) : null;
  return (
    <p className="text-base text-text-primary" data-testid="slip-sentence">
      {slip.drawnOut
        ? best
          ? t.rich('eg.slip.drawnOut', { n: String(slip.moveNumber), played, best })
          : t.rich('eg.slip.drawnOutOnly', { n: String(slip.moveNumber), played })
        : best
        ? t.rich(target === 'win' ? 'eg.slip.win' : 'eg.slip.draw', { played, best })
        : t.rich(target === 'win' ? 'eg.slip.winOnly' : 'eg.slip.drawOnly', { played })}
    </p>
  );
}
