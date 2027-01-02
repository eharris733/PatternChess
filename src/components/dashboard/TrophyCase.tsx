import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { useAchievements } from '../../hooks/useAchievements';
import { useAchievementCollect } from '../../hooks/useAchievementCollect';
import { achievementProgressLabel, type EvaluatedAchievement } from '../../lib/achievements';
import { useT } from '../../i18n/useT';
import { CoinIcon } from '../icons/CoinIcon';
import { TrophyIcon } from '../icons/TrophyIcon';
import { Skeleton } from '../Skeleton';
import { CollectBadge } from '../achievements/CollectBadge';
import { ACHIEVEMENT_TILE_ICON } from '../achievements/achievementIcon';

/** Shelf slots: two rows of three. */
const SLOTS = 6;

type Slot =
  | { kind: 'ready'; a: EvaluatedAchievement; gold: number }
  | { kind: 'won'; a: EvaluatedAchievement }
  | { kind: 'next'; a: EvaluatedAchievement };

/**
 * The trophy case (B1, 2027-01-01): a shelf on the dashboard. Achievements
 * waiting for Collect come first, each with its own Collect button, then the
 * newest collected ones, then the closest ones still to earn with their
 * progress, so a new player sees what to go for. The count of uncollected
 * ones rides on the heading, like the sidebar's.
 */
export function TrophyCase() {
  const t = useT();
  const { achievements, earned, total, isPending } = useAchievements();
  const purses = useAchievementCollect();
  const byId = new Map(achievements.map((a) => [a.id, a]));

  const slots: Slot[] = [];
  for (const r of purses.ready) {
    const a = byId.get(r.id);
    if (a && slots.length < SLOTS) slots.push({ kind: 'ready', a, gold: r.amount });
  }
  const shown = new Set(slots.map((s) => s.a.id));
  for (const c of purses.collected) {
    const a = byId.get(c.id);
    if (a && !shown.has(a.id) && slots.length < SLOTS) {
      slots.push({ kind: 'won', a });
      shown.add(a.id);
    }
  }
  // Earned here but not on the ledger (an achievement with no gold): still a trophy.
  for (const a of achievements) {
    if (slots.length >= SLOTS || slots.length >= 3) break;
    if (a.earned && !shown.has(a.id) && !purses.readyIds.has(a.id)) {
      slots.push({ kind: 'won', a });
      shown.add(a.id);
    }
  }
  const upNext = achievements
    .filter((a) => !a.earned && !shown.has(a.id) && !purses.readyIds.has(a.id))
    .sort((x, y) => y.fraction - x.fraction);
  for (const a of upNext) {
    if (slots.length >= SLOTS) break;
    slots.push({ kind: 'next', a });
  }

  return (
    <section className="flex flex-col gap-2" data-testid="trophy-case">
      <div className="flex items-center justify-between gap-3">
        <h2 className="heading-md flex items-center gap-2">
          {t('trophy.title')}
          <CollectBadge count={purses.count} testId="trophy-case-count" />
        </h2>
        <Link to="/achievements" className="font-mono text-xs font-bold uppercase underline underline-offset-2" data-testid="trophy-case-all">
          {isPending ? t('trophy.all') : t('trophy.allCount', { earned: String(earned), total: String(total) })}
        </Link>
      </div>
      <div className="panel flex flex-col gap-3 p-3">
        {isPending && purses.isPending ? (
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: SLOTS }, (_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : (
          <ul className="grid grid-cols-3 gap-2">
            {slots.map((s) => (
              <TrophySlot
                key={s.a.id}
                slot={s}
                busy={purses.collecting.has(s.a.id)}
                onCollect={() => void purses.collect([s.a.id])}
              />
            ))}
          </ul>
        )}
        {purses.count > 1 && (
          <button
            type="button"
            className="btn-primary w-full gap-1.5"
            disabled={purses.collecting.size > 0}
            onClick={() => void purses.collectAll()}
            data-testid="trophy-case-collect-all"
          >
            <CoinIcon className="h-4 w-4" />
            {t('ach.collectAll', { gold: String(purses.readyGold) })}
          </button>
        )}
      </div>
    </section>
  );
}

function TrophySlot({ slot, busy, onCollect }: { slot: Slot; busy: boolean; onCollect: () => void }) {
  const t = useT();
  const { a } = slot;
  const Icon = ACHIEVEMENT_TILE_ICON[a.icon ?? 'trophy'] ?? TrophyIcon;
  return (
    <li
      className={clsx(
        'flex min-w-0 flex-col items-center gap-1.5 border-2 p-2 text-center',
        slot.kind === 'ready' && 'border-gold-dark bg-gold-light/20 shadow-[2px_2px_0_rgb(var(--text-primary))]',
        slot.kind === 'won' && 'border-text-primary bg-surface-3',
        slot.kind === 'next' && 'border-dashed border-text-primary/60 bg-surface',
      )}
      data-testid={`trophy-${a.id}`}
      data-kind={slot.kind}
    >
      <span
        className={clsx(
          'flex h-9 w-9 items-center justify-center border-2',
          slot.kind === 'next' ? 'border-text-primary/40 text-text-primary/60' : 'border-text-primary bg-[#EFE4C8] text-[#8A5A12]',
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="line-clamp-2 text-xs font-semibold leading-tight text-text-primary">{a.title}</span>
      {slot.kind === 'ready' && (
        <button
          type="button"
          className="btn-primary mt-auto !h-8 w-full gap-1 !px-1 text-[11px]"
          disabled={busy}
          onClick={onCollect}
          aria-label={t('ach.collectGold', { gold: String(slot.gold) })}
          data-testid={`trophy-collect-${a.id}`}
        >
          <CoinIcon className="h-3.5 w-3.5 shrink-0" />
          {/* A phone's slot fits the coin and the amount; the word comes back from sm up. */}
          <span className="hidden sm:inline">{t('ach.collect')}</span>
          <span className="tabular-nums">+{slot.gold}</span>
        </button>
      )}
      {slot.kind === 'next' && (
        <span className="mt-auto flex w-full flex-col gap-1">
          <span className="font-mono text-[10px] tabular-nums text-text-primary">{achievementProgressLabel(a)}</span>
          <span className="h-1.5 border border-text-primary/40 bg-bg" aria-hidden="true">
            <span className="block h-full bg-gold-dark" style={{ width: `${Math.round(a.fraction * 100)}%` }} />
          </span>
        </span>
      )}
    </li>
  );
}
