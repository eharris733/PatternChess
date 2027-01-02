import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { HintIcon } from './icons/HintIcon';
import { ChevronIcon } from './icons/ChevronIcon';
import { UndoIcon } from './icons/UndoIcon';
import { DrillSettingsMenu } from './training/DrillSettingsMenu';
import { useT } from '../i18n/useT';

interface BoardActionBarProps {
  /** Resets the timer when this changes (e.g. blunder index advances). */
  resetKey: string | number;
  /** Timer counts up only while this is true. */
  running: boolean;
  paused: boolean;
  onTogglePaused: () => void;
  /** Show the hint button. */
  showHint: boolean;
  hintLevel: 0 | 1 | 2;
  hintDisabled: boolean;
  onHint: () => void;
  externalUrl?: string | null;
  externalLabel?: string;
  /** The panel's menu has Analyze too: phones leave it out of this row. */
  externalInMenu?: boolean;
  /** Mobile-only prev/next arrows stepping the active line (panel arrows sit below the fold). */
  onStepLine?: ((dir: 1 | -1) => void) | null;
  /** Rewind the last move pair (Endgames tab play-outs only). Hidden when absent. */
  onTakeBack?: () => void;
  takeBackDisabled?: boolean;
  /** Label hints as a count ("Hint 1 of 2", "No hints left"): the endgame play-outs (walkthrough F7). */
  countHints?: boolean;
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function BoardActionBar({
  resetKey,
  running,
  paused,
  onTogglePaused,
  showHint,
  hintLevel,
  hintDisabled,
  onHint,
  externalUrl,
  externalLabel,
  externalInMenu = false,
  onStepLine,
  onTakeBack,
  takeBackDisabled = false,
  countHints = false,
}: BoardActionBarProps) {
  const t = useT();
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    setElapsed(0);
    startRef.current = null;
  }, [resetKey]);

  useEffect(() => {
    if (!running) return;
    startRef.current = Date.now() - elapsed;
    const id = window.setInterval(() => {
      if (startRef.current != null) setElapsed(Date.now() - startRef.current);
    }, 250);
    return () => {
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, resetKey]);

  const hintLabel = countHints
    ? hintLevel === 0
      ? t('board.hintCount', { n: 1 })
      : hintLevel === 1
        ? t('board.hintCount', { n: 2 })
        : t('board.noHintsLeft')
    : hintLevel === 0
      ? t('board.hint')
      : hintLevel === 1
        ? t('board.showMove')
        : t('board.hintShown');
  // The cost is stated before the click: level 1 is free, level 2 forfeits credit.
  const hintTitle =
    hintLevel === 0
      ? t('board.hintTitle1')
      : hintLevel === 1
        ? t('board.hintTitle2')
        : t('board.hintShown');

  return (
    <div className="flex items-center gap-2 lg:max-w-[min(640px,calc(100dvh-var(--board-chrome,5rem)))] mx-auto w-full whitespace-nowrap">
      <span
        className="font-mono text-sm text-text-secondary tabular-nums px-2"
        aria-label={t('board.elapsed')}
        title={t('board.elapsed')}
      >
        {formatElapsed(elapsed)}
      </span>

      <button
        type="button"
        className="btn-ghost text-sm h-8 lg:h-10"
        onClick={onTogglePaused}
        aria-label={paused ? t('board.resume') : t('board.pause')}
        title={paused ? t('board.resume') : t('board.pause')}
      >
        {paused ? '▶' : '⏸'}
      </button>

      <div className="flex-1" />

      {onStepLine && (
        <>
          <button
            type="button"
            aria-label={t('board.prevMove')}
            onClick={() => onStepLine(-1)}
            className="btn-ghost h-8 px-3 lg:hidden"
          >
            <ChevronIcon className="h-4 w-4 rotate-180" />
          </button>
          <button
            type="button"
            aria-label={t('board.nextMove')}
            onClick={() => onStepLine(1)}
            className="btn-ghost h-8 px-3 lg:hidden"
          >
            <ChevronIcon className="h-4 w-4" />
          </button>
        </>
      )}

      {onTakeBack && (
        <button
          type="button"
          className="btn-ghost text-sm h-8 lg:h-10 inline-flex items-center gap-1.5"
          onClick={onTakeBack}
          disabled={takeBackDisabled}
          title={t('board.takeBackTitle')}
        >
          <UndoIcon className="h-4 w-4" />
          {t('board.takeBack')}
        </button>
      )}

      {showHint && (
        <button
          type="button"
          className="btn-ghost text-sm h-8 lg:h-10 inline-flex items-center gap-1.5"
          onClick={onHint}
          disabled={hintDisabled}
          title={hintTitle}
        >
          <HintIcon className="h-4 w-4" />
          {hintLabel}
        </button>
      )}

      {externalUrl && (
        <a
          className={clsx('btn-ghost text-sm h-8 lg:h-10', externalInMenu && 'hidden lg:inline-flex')}
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={externalLabel ?? t('board.analyze')}
        >
          {t('board.analyzeShort')}
        </a>
      )}

      <DrillSettingsMenu />
    </div>
  );
}
