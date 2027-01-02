import { PathProgressBlock } from '../path/PathCard';
import type { PathState } from '../../hooks/usePathProgress';
import type { RankProgress } from '../../lib/ranks';
import { rankId, withRenown } from '../../lib/ranks';
import { rewardTitle, rewardsForRung } from '../../lib/rewards';
import { rankNeeds } from '../insights/RankBadge';
import { RewardPreview } from '../rewards/RewardPreview';
import { ProgressLine } from './FactBar';
import { useT } from '../../i18n/useT';

/**
 * One progress meter (2026-12-30 audit, row 3.8): the knight's rank, the bar
 * to the next one and what it still needs, with the next cosmetic reward
 * (still unlocked by positions trained, src/lib/rewards.ts) folded in below.
 * The full reward ladder stays one tap away (the path's own toggle; /path opens it).
 */
export function RankProgressBlock({ rank, path, pathOn, startOpen = false }: { rank: RankProgress; path: PathState; pathOn: boolean; startOpen?: boolean }) {
  const t = useT();
  const name = withRenown(t.label('rank', rankId(rank.current), rank.current.name), rank.renown);
  const rewards = pathOn && path.next ? rewardsForRung(path.next.at) : [];
  return (
    <div className="flex flex-col gap-2" data-testid="rank-progress">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold" data-testid="rank-line">
          {name}
        </span>
        {rank.next && (
          <span className="shrink-0 text-sm" data-testid="rank-next">
            {t('rank.next', { name: t.label('rank', rankId(rank.next), rank.next.name) })}
          </span>
        )}
      </div>
      <ProgressLine pct={100 * rank.fraction} />
      {rank.next && <span className="text-sm" data-testid="rank-needs">{rankNeeds(t, rank)}</span>}
      {rewards.length > 0 && path.remaining != null && (
        <div className="flex flex-col gap-1.5 border-t-2 border-text-primary/10 pt-2" data-testid="rank-reward">
          <span className="text-sm font-semibold">{t('rank.reward', { count: path.remaining })}</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {rewards.map((r) => (
              <span key={r.id} className="flex items-center gap-2 text-sm">
                <RewardPreview item={r.item} size="sm" />
                {rewardTitle(r.item)}
              </span>
            ))}
          </div>
        </div>
      )}
      {pathOn && <PathProgressBlock path={path} startOpen={startOpen} ladderOnly />}
    </div>
  );
}
