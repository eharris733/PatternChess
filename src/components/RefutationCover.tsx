import { useT } from '../i18n/useT';

/**
 * Over a board that is showing a refutation (2026-12-30 audit, row 3.12: 54
 * players rage-clicked a locked board with no label). It names what is
 * playing, and one tap anywhere on the board skips it and retries.
 */
export function RefutationCover({ onTap, watching = true, testId = 'refutation-cover' }: { onTap: () => void; /** A line is playing (else just the held move). */ watching?: boolean; testId?: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onTap}
      className="absolute inset-0 z-10 flex items-end justify-center bg-transparent pb-3"
      aria-label={t('refute.tapRetry')}
      data-testid={testId}
    >
      <span className="border-2 border-text-primary bg-surface px-3 py-1.5 font-mono text-xs font-bold text-text-primary shadow-[3px_3px_0_0_rgba(0,0,0,0.85)]">
        {watching && (
          <>
            {t('refute.watching')} <span aria-hidden>·</span>{' '}
          </>
        )}
        {t('refute.tapRetry')}
      </span>
    </button>
  );
}
