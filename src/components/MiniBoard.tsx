import { useMemo } from 'react';
import clsx from 'clsx';
import type { Key } from 'chessground/types';
import { ChessgroundReact } from '../chess/chessgroundReact';

/** One arrow drawn on a thumbnail (e.g. the move the player actually played, in red). */
export interface MiniBoardArrow {
  from: string;
  to: string;
  brush?: 'red' | 'green' | 'blue' | 'yellow' | 'brilliant' | 'great';
}

/** Static non-interactive board thumbnail for list cards and previews. */
export function MiniBoard({
  fen,
  orientation = 'white',
  className,
  arrow,
}: {
  fen: string;
  orientation?: 'white' | 'black';
  className?: string;
  arrow?: MiniBoardArrow | null;
}) {
  const from = arrow?.from;
  const to = arrow?.to;
  const brush = arrow?.brush ?? 'red';
  const config = useMemo(
    () => ({
      fen,
      orientation,
      viewOnly: true,
      coordinates: false,
      animation: { enabled: false, duration: 0 },
      highlight: { lastMove: false, check: false },
      drawable: { autoShapes: from && to ? [{ orig: from as Key, dest: to as Key, brush }] : [] },
    }),
    [fen, orientation, from, to, brush],
  );

  return (
    <div className={clsx('aspect-square pointer-events-none', className)}>
      <ChessgroundReact config={config} />
    </div>
  );
}
