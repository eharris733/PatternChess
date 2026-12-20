import { Skeleton } from '../Skeleton';
import { SPACED_REPETITION_DAYS } from '../../models/blunder';

/**
 * The drill screen's shape while a position loads: the board box is sized
 * exactly like BoardPanel's, and a focus session holds the banner's slot, so
 * the real drill lands without moving anything.
 */
export function TrainingSkeleton({ label, banner = false }: { label: string; banner?: boolean }) {
  return (
    <div className="drill-grid grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6" aria-busy="true" aria-label={label}>
      <div className="drill-col flex flex-col gap-3">
        {banner && <div data-drill-banner><Skeleton className="h-9 w-full" /></div>}
        <Skeleton className="aspect-square w-full max-w-[min(640px,calc(100dvh-var(--board-chrome,5rem)))] mx-auto" />
        <Skeleton className="h-12 w-full" />
      </div>
      <aside className="card hidden flex-col gap-4 self-start lg:flex">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-24" />
        <div className="flex gap-1.5">
          {Array.from({ length: SPACED_REPETITION_DAYS.length }).map((_, i) => (
            <Skeleton key={i} className="h-3 w-3" />
          ))}
        </div>
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="mt-auto h-10 w-full" />
      </aside>
    </div>
  );
}
