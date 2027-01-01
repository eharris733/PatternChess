import { useT } from '../../i18n/useT';

/**
 * The first visit's note (2026-12-16 review, item 7), in the side panel since
 * 2027-01-01 (audit 4.14): it stays until "Play it out" or the first move.
 */
export function EndgamesIntroBubble({ onDismiss }: { onDismiss: () => void }) {
  const t = useT();
  return (
    <div className="flex">
      <div
        className="w-full border-2 border-text-primary bg-text-primary px-4 py-3 text-bg shadow-[4px_4px_0_rgb(var(--gold-light))]"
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
