import clsx from 'clsx';
import { useShareReferral } from '../../hooks/useShareReferral';
import { useT } from '../../i18n/useT';
import { HeartIcon } from '../icons/HeartIcon';

/**
 * A small "Earn Supporter" tag on a Share button: shared links carry the
 * invite code, and a friend who joins and trains earns the sharer 3 months of
 * Supporter. Hidden when the share dialog wouldn't mention it either (guests,
 * paying subscribers). `badge` pins it on the button's top edge (the button
 * needs `relative`), for tight button rows such as the Vault cards.
 */
export function ShareRewardTag({ badge = false }: { badge?: boolean }) {
  const t = useT();
  const { showReward } = useShareReferral();
  if (!showReward) return null;
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap border border-accent px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase leading-none tracking-wide text-text-primary',
        badge ? 'pointer-events-none absolute -top-2.5 right-1.5 bg-surface' : 'bg-accent/10',
      )}
      data-testid="share-reward-tag"
    >
      <HeartIcon className="h-3 w-3" />
      {t('share.rewardTag')}
    </span>
  );
}
