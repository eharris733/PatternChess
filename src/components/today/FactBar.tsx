import clsx from 'clsx';

/** A thin bar, filled to `pct`. `tick` marks where similar players stand. */
export function ProgressLine({ pct, tick = null, className }: { pct: number; tick?: number | null; className?: string }) {
  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  return (
    <span className={clsx('relative block h-2.5 w-full border border-text-primary/20 bg-text-primary/10', className)} aria-hidden>
      <span
        className="absolute inset-y-0 left-0 bg-gold-dark transition-[width] duration-300"
        style={{ width: `${clamp(pct)}%` }}
      />
      {tick != null && <span className="absolute -top-1 h-4 w-0.5 bg-text-primary" style={{ left: `${clamp(tick)}%` }} />}
    </span>
  );
}

/** One line of an opened dashboard row: a name, its number, and a thin bar. Tappable with `onClick`. */
export function FactBar({
  label,
  value,
  pct,
  tick,
  onClick,
  testId,
}: {
  label: string;
  value: string | number;
  pct: number;
  tick?: number | null;
  onClick?: () => void;
  testId?: string;
}) {
  const inner = (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0">{label}</span>
        <span className="shrink-0 font-mono text-sm font-bold tabular-nums">{value}</span>
      </span>
      <ProgressLine pct={pct} tick={tick} />
    </>
  );
  return onClick ? (
    <button
      type="button"
      className="flex w-full flex-col gap-1.5 py-1 text-left transition-colors hover:bg-accent/10"
      onClick={onClick}
      data-testid={testId}
    >
      {inner}
    </button>
  ) : (
    <div className="flex w-full flex-col gap-1.5 py-1" data-testid={testId}>
      {inner}
    </div>
  );
}
