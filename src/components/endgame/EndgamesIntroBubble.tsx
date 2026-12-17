import { useT } from '../../i18n/useT';

/**
 * The first visit's bubble over the board (2026-12-16 review, item 7). It
 * sits over the board until "Play it out"; once dismissed nothing covers it.
 */
export function EndgamesIntroBubble({ onDismiss }: { onDismiss: () => void }) {
  const t = useT();
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-text-primary/10 p-4">
      <div
        className="w-full max-w-sm border-2 border-text-primary bg-text-primary px-4 py-3 text-bg shadow-[4px_4px_0_rgb(var(--gold-light))]"
        role="dialog"
        aria-label={t('eg.intro.title')}
        data-testid="endgames-intro"
      >
        <p className="text-[15px] leading-snug">{t('eg.intro.body')}</p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="font-mono text-xs font-semibold">{t('eg.intro.firstTime')}</span>
          <button
            type="button"
            className="min-h-9 border-2 border-bg px-3 font-mono text-sm font-semibold hover:bg-bg hover:text-text-primary"
            onClick={onDismiss}
            data-testid="endgames-intro-go"
            autoFocus
          >
            {t('eg.intro.go')}
          </button>
        </div>
      </div>
    </div>
  );
}
