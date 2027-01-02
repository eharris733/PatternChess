import { useT } from '../i18n/useT';

/** A mouse and keyboard (no touch screen): the cover names Space. */
function finePointer(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
}

/**
 * Over a board that is showing a refutation (2026-12-30 audit, row 3.12: 54
 * players rage-clicked a locked board with no label). It names what is
 * playing and holds there: a click or tap anywhere on the board, the Try
 * again button or Space retries. The button is full size and says "(Space)"
 * on a desktop (walkthrough F4: the old pill was too small, said "Tap" on a
 * laptop and never mentioned Space).
 */
export function RefutationCover({
  onTap,
  watching = true,
  toAnswer = false,
  testId = 'refutation-cover',
}: {
  onTap: () => void;
  /** A line is playing (else just the held move). */
  watching?: boolean;
  /** The last try: the press shows the answer (it also comes by itself). */
  toAnswer?: boolean;
  testId?: string;
}) {
  const t = useT();
  const desktop = finePointer();
  return (
    <button
      type="button"
      onClick={onTap}
      className="absolute inset-0 z-10 flex flex-col items-center justify-end gap-2 bg-transparent pb-4"
      aria-label={t('refute.tryAgain')}
      data-testid={testId}
    >
      {watching && (
        <span className="border-2 border-text-primary bg-surface px-2 py-0.5 font-mono text-xs font-bold text-text-primary">
          {t('refute.watching')}
        </span>
      )}
      <span
        className="btn-primary pointer-events-none min-w-[11rem] px-5 text-sm"
        data-testid={`${testId}-button`}
      >
        {toAnswer ? t('refute.seeAnswer') : desktop ? t('refute.tryAgainSpace') : t('refute.tapRetry')}
      </span>
    </button>
  );
}
