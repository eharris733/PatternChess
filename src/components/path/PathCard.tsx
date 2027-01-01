import { useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import type { PathState } from '../../hooks/usePathProgress';
import { useT } from '../../i18n/useT';
import { ProgressLine } from '../today/FactBar';
import { CheckIcon } from '../icons/CheckIcon';
import { CoinIcon } from '../icons/CoinIcon';
import { RewardPreview } from '../rewards/RewardPreview';
import { rewardTitle, rewardsForRung } from '../../lib/rewards';

/**
 * The progression ladder: milestones on lifetime positions trained. Each rung
 * unlocks cosmetic rewards (src/lib/rewards.ts) and a short article
 * (supporter-only text; everyone sees the teaser). It sits in the dashboard's
 * Progress row (2026-12-19): the bar to the next reward, and every rung one
 * tap away. /path opens both.
 */
export function PathProgressBlock({ path, startOpen = false, ladderOnly = false }: { path: PathState; startOpen?: boolean; ladderOnly?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(startOpen);
  const nextRewards = path.next ? rewardsForRung(path.next.at) : [];

  return (
    <div className="flex flex-col gap-3" data-testid="path-card">
      {/* ladderOnly: the rank block (RankProgressBlock) already shows the next reward, one meter only (audit 3.8). */}
      {!ladderOnly && (
      <>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <span data-testid="path-trained">{t('newToday.pathPill', { count: path.trained })}</span>
          {path.next && (
            <span className="shrink-0 font-mono text-sm font-bold tabular-nums">{t('plan.countOf', { done: path.trained, goal: path.next.at })}</span>
          )}
        </div>
        {path.next && <ProgressLine pct={(100 * path.trained) / path.next.at} />}
      </div>
      {path.next ? (
        nextRewards.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {nextRewards.map((r) => (
              <span key={r.id} className="flex items-center gap-2 text-sm">
                <RewardPreview item={r.item} size="sm" />
                {rewardTitle(r.item)}
              </span>
            ))}
          </div>
        )
      ) : (
        <p>{t('path.top')}</p>
      )}
      </>
      )}
      <button
        type="button"
        className="btn-primary w-full"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="path-toggle"
      >
        {open ? t('path.hide') : t('path.show')}
      </button>
      {open && (
        <>
          <div className="flex flex-wrap gap-2">
            <Link to="/profile#look" className="btn-outline h-10 px-3 text-sm">
              {t('path.look')}
            </Link>
            {!path.isSupporter && (
              <Link to="/supporter" className="btn-ghost h-10 gap-1.5 px-3 text-xs">
                <CoinIcon className="h-3.5 w-3.5" /> {t('path.openAll')}
              </Link>
            )}
          </div>
          <PathLadder path={path} />
        </>
      )}
    </div>
  );
}

function PathLadder({ path }: { path: PathState }) {
  const t = useT();
  return (
      <ol className="flex flex-col" data-testid="path-rungs">
        {path.rungs.map((rung, i) => {
          const reached = path.trained >= rung.at;
          const isNext = i === path.reached;
          const open = reached || path.isSupporter;
          return (
            <li
              key={rung.at}
              data-testid="path-rung"
              data-state={reached ? 'reached' : isNext ? 'next' : 'locked'}
              className="relative flex gap-4 pb-6 last:pb-0"
            >
              {i < path.rungs.length - 1 && (
                <span
                  aria-hidden
                  className={clsx('absolute left-[15px] top-8 bottom-0 w-0.5', reached ? 'bg-gold-dark' : 'bg-text-primary/15')}
                />
              )}
              <span
                className={clsx(
                  'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center border-2 font-mono text-xs',
                  reached
                    ? 'border-gold-dark bg-gold-dark text-bg'
                    : isNext
                      ? 'border-gold-dark bg-surface text-gold-dark'
                      : 'border-text-primary/25 bg-surface text-text-primary',
                )}
              >
                {reached ? <CheckIcon className="h-4 w-4" /> : i + 1}
              </span>
              <div className={clsx('flex flex-1 flex-col gap-1 pt-1', !open && 'opacity-70')}>
                <span className="font-mono text-xs tabular-nums text-text-primary">
                  {t('path.rung', { count: rung.at })}
                  {isNext && path.remaining != null && ` · ${t('path.toGo', { count: path.remaining })}`}
                </span>
                {rung.article ? (
                  open ? (
                    <Link to={`/path/${rung.article.slug}`} className="inline-flex items-center gap-1.5 font-semibold text-text-primary underline-offset-4 hover:underline">
                      {rung.article.title}
                      {!path.isSupporter && <CoinIcon className="h-3 w-3" title={t('path.supporterArticle')} />}
                    </Link>
                  ) : (
                    <span className="font-semibold text-text-primary">{rung.article.title}</span>
                  )
                ) : null}
                {rewardsForRung(rung.at).length > 0 && (
                  <ul className="mt-1 flex flex-wrap gap-2" data-testid="rung-rewards">
                    {rewardsForRung(rung.at).map((r) => (
                      <li
                        key={r.id}
                        className={clsx(
                          'flex items-center gap-2 border-2 bg-surface px-2 py-1',
                          reached ? 'border-gold-dark' : 'border-text-primary/20',
                        )}
                      >
                        <RewardPreview item={r.item} size="sm" />
                        <span className="text-xs text-text-primary">{rewardTitle(r.item)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
  );
}
