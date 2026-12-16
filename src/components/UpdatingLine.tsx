import { useT } from '../i18n/useT';

/**
 * The thin "Updating…" line over content shown from the saved copy while a
 * fresh read runs (onboarding overhaul, item 9). Renders nothing otherwise,
 * so it never takes space when the data is current.
 */
export function UpdatingLine({ active, className = '' }: { active: boolean; className?: string }) {
  const t = useT();
  if (!active) return null;
  return (
    <div
      role="status"
      data-testid="updating-line"
      className={`flex items-center gap-2 border-t-2 border-accent pt-1 font-mono text-[11px] text-text-primary ${className}`}
    >
      <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none" aria-hidden />
      {t('common.updating')}
    </div>
  );
}
