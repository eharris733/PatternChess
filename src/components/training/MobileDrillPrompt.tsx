import clsx from 'clsx';
import type { Blunder } from '../../models/blunder';
import { drillSide } from '../../state/drills/drillSide';
import { useT } from '../../i18n/useT';
import { useMediaQuery } from '../../hooks/useMediaQuery';

/**
 * Phones (2026-12-03): what to do, above the board, so a player never has to
 * scroll to learn whose move it is. One line: side to move, "Move 2 of 3" for
 * a multi-move line, and the queue position. Desktop keeps it in the panel.
 */
export function MobileDrillPrompt({
  blunder,
  index,
  total,
  movesRequired,
  drillPly,
}: {
  blunder: Blunder;
  index: number;
  total: number;
  movesRequired: number;
  drillPly: number;
}) {
  const t = useT();
  // Rendered only below lg (not CSS-hidden), so the panel's prompt stays the only one on desktop.
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const side = drillSide(blunder);
  const opening = blunder.kind === 'opening';
  if (isDesktop) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-text-primary min-h-6" data-testid="mobile-drill-prompt">
      <span
        className={clsx('w-3 h-3 shrink-0 rounded-full border-2 border-text-primary', side === 'white' ? 'bg-surface' : 'bg-black')}
      />
      <span className="font-semibold">
        {side === 'white'
          ? opening
            ? t('train.panel.playMoveWhite')
            : t('train.panel.whiteToPlay')
          : opening
            ? t('train.panel.playMoveBlack')
            : t('train.panel.blackToPlay')}
      </span>
      {movesRequired > 1 && (
        <span className="font-mono text-xs tabular-nums">
          {t('train.panel.moveOf', { at: Math.floor(drillPly / 2) + 1, total: movesRequired })}
        </span>
      )}
      <span className="ml-auto font-mono text-xs tabular-nums text-gold-dark">{`${index + 1}/${total}`}</span>
    </div>
  );
}
