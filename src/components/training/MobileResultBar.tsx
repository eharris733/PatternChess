import clsx from 'clsx';

/**
 * Phones: a drill's verdict and its next step, pinned to the bottom edge so
 * they never cover the board (the final position stays visible) and never
 * sit below the fold. Desktop shows the same in the side panel, so callers
 * render this only below lg. Space still triggers the action via the
 * screen's own keyboard handler.
 */
export function MobileResultBar({
  message,
  toneClass,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  message: string;
  toneClass: string;
  actionLabel: string;
  onAction: () => void;
  /** A second, quieter action beside the main one ("Try again" after a miss). */
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <>
      <div className="h-20 lg:hidden" aria-hidden />
      <div
        className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t-2 border-text-primary bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden"
        role="status"
        data-testid="mobile-drill-result"
      >
        <p className={clsx('min-w-0 flex-1 font-semibold leading-tight', toneClass)}>{message}</p>
        {secondaryLabel && onSecondary && (
          <button type="button" className="btn-outline shrink-0" onClick={onSecondary} data-testid="mobile-drill-secondary">
            {secondaryLabel}
          </button>
        )}
        <button type="button" className="btn-primary shrink-0" onClick={onAction}>
          {actionLabel}
        </button>
      </div>
    </>
  );
}

export const RESULT_TONE_TEXT: Record<string, string> = {
  success: 'text-correct',
  warning: 'text-mistake',
  danger: 'text-incorrect',
  info: 'text-inaccuracy',
};
