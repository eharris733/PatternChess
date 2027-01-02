import clsx from 'clsx';

/** Badge text for achievements waiting to be collected: 1, 2, … 9, then "9+". */
export function collectBadgeLabel(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? '9+' : String(count);
}

/**
 * The count of achievements ready to collect (B1): a square gold tag with an
 * ink border, on the sidebar entry, the profile trophy, the trophy case and
 * its notice. Renders nothing at 0.
 */
export function CollectBadge({ count, className, testId }: { count: number; className?: string; testId?: string }) {
  const label = collectBadgeLabel(count);
  if (!label) return null;
  return (
    <span
      data-testid={testId}
      className={clsx(
        'inline-flex h-5 min-w-[1.25rem] items-center justify-center border-2 border-text-primary bg-gold-light px-1 font-mono text-[11px] font-bold leading-none tabular-nums text-text-primary',
        className,
      )}
    >
      {label}
    </span>
  );
}
