import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useAchievementCollect } from '../../hooks/useAchievementCollect';
import { CollectBadge } from './CollectBadge';
import { TrophyIcon } from '../icons/TrophyIcon';
import { useT } from '../../i18n/useT';

/**
 * Trophy next to the profile name: opens /achievements, with a badge for
 * achievements waiting to be collected (B1: they pay only on Collect).
 */
export function AchievementsTrophyLink({ className }: { className?: string }) {
  const t = useT();
  const { count } = useAchievementCollect();
  return (
    <Link
      to="/achievements"
      data-testid="achievements-link"
      aria-label={count > 0 ? t('achievements.linkNew', { count }) : t('achievements.link')}
      title={t('achievements.link')}
      className={clsx(
        'relative inline-flex h-9 w-9 items-center justify-center border-2 border-text-primary/20 text-gold-dark transition-colors hover:border-accent',
        className,
      )}
    >
      <TrophyIcon className="h-5 w-5" />
      <CollectBadge count={count} testId="achievements-unseen" className="absolute -right-2.5 -top-2.5" />
    </Link>
  );
}
