import { useLocation } from 'react-router-dom';
import { Skeleton, SkeletonLabel } from './Skeleton';
import { TrainingSkeleton } from './training/TrainingSkeleton';
import { useT } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';

/** What each app page waits for, named on its skeleton (2026-12-16). */
const WAITING_FOR: [RegExp, MessageKey][] = [
  [/^\/dashboard/, 'skel.dashboard'],
  [/^\/openings/, 'skel.openings'],
  [/^\/endgames/, 'skel.endgames'],
  [/^\/vault/, 'skel.vault'],
  [/^\/play/, 'skel.play'],
  [/^\/courses/, 'skel.courses'],
];

/**
 * What an app page shows while its chunk or the session loads: a page-shaped
 * skeleton inside the shell, never a centred "Loading…" that the page then
 * replaces wholesale. A /training deep link (a focus in `location.state`)
 * gets the drill's board layout. `retrying`: the account read failed once and
 * is being tried again.
 */
export function RouteSkeleton({ retrying = false }: { retrying?: boolean }) {
  const t = useT();
  const location = useLocation() as { pathname: string; state?: unknown };
  if (!retrying && location.pathname === '/training' && location.state) {
    return <TrainingSkeleton label={t('common.loading')} />;
  }
  const key = WAITING_FOR.find(([re]) => re.test(location.pathname))?.[1];
  const label = retrying ? t('account.retrying') : key ? t(key) : t('common.loading');
  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6" aria-busy="true" aria-label={label}>
      <SkeletonLabel>{label}</SkeletonLabel>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-2/3" />
      </div>
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
