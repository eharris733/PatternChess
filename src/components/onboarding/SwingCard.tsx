import { useMemo } from 'react';
import clsx from 'clsx';
import type { Blunder } from '../../models/blunder';
import { uciToSan } from '../../chess/moveUtils';
import { winPercent } from '../../chess/winningChances';
import { MiniBoard } from '../MiniBoard';
import { useT } from '../../i18n/useT';

/** "23…Qb6" / "23. Qb6": the move the player actually played, in game notation. */
export function playedMoveLabel(b: Pick<Blunder, 'fen' | 'playedMove' | 'moveNumber' | 'sideToMove'>): string {
  const san = uciToSan(b.fen, b.playedMove) ?? b.playedMove;
  return b.sideToMove === 'black' ? `${b.moveNumber}…${san}` : `${b.moveNumber}. ${san}`;
}

/**
 * One of the player's own blunders, as a first impression: the position before
 * it, the move they played as a red arrow, and the swing in winning chances
 * ("You had a 78% chance to win. After 23…Qb6 it was 12%."). Evals are stored
 * from the mover's side before and the opponent's side after the move.
 */
export function SwingCard({
  blunder,
  size = 'lg',
  testId,
}: {
  blunder: Blunder;
  size?: 'lg' | 'sm';
  testId?: string;
}) {
  const t = useT();
  const before = Math.round(winPercent(blunder.evalBefore));
  const after = Math.round(winPercent(-blunder.evalAfter));
  const move = useMemo(() => playedMoveLabel(blunder), [blunder]);
  const arrow = blunder.playedMove.length >= 4 ? { from: blunder.playedMove.slice(0, 2), to: blunder.playedMove.slice(2, 4) } : null;
  return (
    <figure
      className={clsx(
        'bg-surface rounded-none border-2 border-text-primary shadow-card flex',
        size === 'lg' ? 'flex-col sm:flex-row gap-4 p-4 items-center' : 'flex-col gap-2 p-3',
      )}
      data-testid={testId}
    >
      <MiniBoard
        fen={blunder.fen}
        orientation={blunder.sideToMove === 'black' ? 'black' : 'white'}
        arrow={arrow}
        className={size === 'lg' ? 'w-56 shrink-0' : 'w-full'}
      />
      <figcaption className="flex flex-col gap-2 text-left">
        <span className="self-start font-mono text-xs px-2 py-0.5 border-2 border-incorrect text-incorrect">
          {t('onboarding.swing.cost', { pct: String(blunder.evalSwing) })}
        </span>
        <p className={clsx('text-text-primary', size === 'sm' && 'text-sm')}>
          {t('onboarding.swing.facts', { before: String(before), move, after: String(after) })}
        </p>
      </figcaption>
    </figure>
  );
}
