import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GearIcon } from '../icons/GearIcon';
import { useDrillFeedbackPrefs } from '../../hooks/useDrillFeedbackPrefs';
import { useT } from '../../i18n/useT';

/**
 * Gear button + popover with the post-miss drill-feedback setting (autoplay;
 * the answer's timing is fixed: three tries, then it shows). Lives in
 * BoardActionBar so every drill surface (tactics, queue endgames, /endgames)
 * gets it. The same toggle also appears on /profile; both go through
 * useDrillFeedbackPrefs so they stay in sync.
 */
export function DrillSettingsMenu() {
  const t = useT();
  const { autoplay, error, setAutoplay } = useDrillFeedbackPrefs();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  // On top of everything, above the button, and always inside the window: the
  // board's box used to cut it off.
  useLayoutEffect(() => {
    if (!open) return setAt(null);
    const place = () => {
      const button = rootRef.current?.getBoundingClientRect();
      const card = cardRef.current?.getBoundingClientRect();
      if (!button || !card) return;
      const above = button.top - card.height - 8;
      setAt({
        left: Math.max(8, Math.min(button.right, window.innerWidth - 8) - card.width),
        top: above >= 8 ? above : Math.max(8, Math.min(button.bottom + 8, window.innerHeight - card.height - 8)),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !cardRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="btn-ghost h-8 lg:h-10 px-2 inline-flex items-center"
        aria-label={t('drillSettings.label')}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t('drillSettings.label')}
        onClick={() => setOpen((o) => !o)}
      >
        <GearIcon className="h-4 w-4" />
      </button>
      {open && createPortal(
        <div
          ref={cardRef}
          role="dialog"
          aria-label={t('drillSettings.label')}
          className="card fixed z-50 flex w-72 max-w-[calc(100vw-1rem)] flex-col gap-3 p-4 shadow-lg"
          style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
          data-testid="drill-settings"
        >
          <p className="label">{t('drillSettings.afterMiss')}</p>
          <label className="flex items-start gap-2 select-none text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={autoplay}
              onChange={(e) => setAutoplay(e.target.checked)}
            />
            <span>
              {t('drillSettings.autoplay')}
              <span className="block text-text-primary text-xs">{t('drillSettings.autoplayHelp')}</span>
            </span>
          </label>
          {error && <p className="text-incorrect text-xs">{error}</p>}
        </div>,
        document.body,
      )}
    </div>
  );
}
