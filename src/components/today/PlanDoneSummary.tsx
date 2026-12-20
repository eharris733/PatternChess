import { useState } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useAchievements } from '../../hooks/useAchievements';
import { usePathProgress } from '../../hooks/usePathProgress';
import { useLeaderboard } from '../../hooks/useLeaderboard';
import { useFeature } from '../../hooks/useFeature';
import type { DailyPlan, PlanStepId } from '../../hooks/useDailyPlan';
import { useT, type Translator } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { CheckIcon } from '../icons/CheckIcon';
import { FlameIcon } from '../icons/FlameIcon';
import { planSummaryText } from '../CommitmentPicker';
import { GoalLine } from './GoalLine';

/** Rank shown on the plan-done screen only inside this week's top 10. */
const TOP_RANK = 10;

interface NewItem {
  id: string;
  pill: string;
  line: string;
  kind: 'path' | 'achievement' | 'leaderboard';
}

/**
 * What's new today, for the plan-done line: a Path rung crossed today, the
 * achievements earned today, and a top-10 weekly leaderboard rank
 * (2026-12-16 review, item 10: the extras show up here, never mid-drill).
 */
export function useNewToday(plan: DailyPlan): NewItem[] {
  const t = useT();
  const pathOn = useFeature('path');
  const path = usePathProgress();
  const { achievements, earnedTodayIds } = useAchievements();
  const board = useLeaderboard('solved', 'week');
  const items: NewItem[] = [];
  if (pathOn && !path.isPending) {
    const before = path.trained - plan.drillsToday;
    const crossed = path.rungs.filter((r) => r.at > before && r.at <= path.trained).pop();
    if (crossed) {
      items.push({
        id: `path-${crossed.at}`,
        kind: 'path',
        pill: t('newToday.pathPill', { count: crossed.at }),
        line: t('newToday.pathLine', { count: crossed.at }),
      });
    }
  }
  for (const a of achievements) {
    if (!earnedTodayIds.includes(a.id)) continue;
    items.push({ id: `ach-${a.id}`, kind: 'achievement', pill: a.title, line: a.description });
  }
  const rank = board.data?.me?.rank ?? null;
  if (rank != null && rank <= TOP_RANK) {
    items.push({
      id: 'leaderboard',
      kind: 'leaderboard',
      pill: t('newToday.rankPill', { rank: String(rank) }),
      line: t('newToday.rankLine', { rank: String(rank) }),
    });
  }
  return items;
}

const STEP_LABEL: Record<PlanStepId, MessageKey> = {
  lesson: 'planRun.step.lesson',
  train: 'planRun.step.train',
  openings: 'planRun.step.openings',
  endgames: 'planRun.step.endgames',
  play: 'planRun.step.play',
};

function stepCount(plan: DailyPlan, id: PlanStepId, t: Translator): string {
  switch (id) {
    case 'lesson':
      return t('planRun.stepDone');
    case 'train':
      return `${plan.drillsToday}/${plan.goals.positionsPerDay}`;
    case 'openings':
      return `${plan.openingsToday}/${plan.openingsGoal}`;
    case 'endgames':
      return `${plan.playoutsToday}/${plan.endgamesGoal}`;
    case 'play':
      return `${plan.gamesToday}/${plan.goals.gamesPerDay}`;
  }
}

const NEW_LABEL: Record<NewItem['kind'], MessageKey> = {
  path: 'nav.path',
  achievement: 'newToday.achievement',
  leaderboard: 'nav.leaderboards',
};

/**
 * "Today's plan is done · 3 days" plus what's new today as pills, with the
 * checklist, goal line and tomorrow's plan behind Details (2026-12-16
 * review, items 4 and 10). Shared by Today and the end of a plan run.
 */
/** `showGoal`: repeat the goal line in the details (off on Today, which shows it above). */
export function PlanDoneSummary({ plan, showGoal = false }: { plan: DailyPlan; showGoal?: boolean }) {
  const t = useT();
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  const fresh = useNewToday(plan);
  const streak = profile?.currentStreakDays ?? 0;
  return (
    <section className="card flex flex-col gap-2 px-4 py-3" data-testid="plan-done">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="plan-done-toggle"
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-text-primary">
          <CheckIcon className="h-4 w-4 text-correct" />
          <span className="font-semibold">{t('plan.doneLine')}</span>
          {streak > 0 && (
            <span className="inline-flex items-center gap-1 text-sm" data-testid="plan-done-streak">
              <FlameIcon className="h-4 w-4" />
              {t('plan.streakDays', { count: streak })}
            </span>
          )}
        </span>
        <span className="shrink-0 text-sm underline underline-offset-2">{open ? t('common.hide') : t('plan.details')}</span>
      </button>
      {fresh.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm" data-testid="new-today">
          <span className="label">{t('newToday.title')}</span>
          {fresh.map((n) => (
            <span key={n.id} className="border-2 border-correct bg-correct/10 px-2 py-0.5 font-mono text-xs font-bold text-correct">
              {n.pill}
            </span>
          ))}
        </div>
      )}
      {open && (
        <div className="flex flex-col gap-3 pt-2" data-testid="plan-done-details">
          <ul className="flex flex-col divide-y-2 divide-text-primary/10 border-y-2 border-text-primary/10">
            {plan.steps.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2">
                <CheckIcon className="h-4 w-4 text-correct" />
                <span className="flex-1 text-sm text-text-primary">{t(STEP_LABEL[s.id])}</span>
                <span className="font-mono text-sm tabular-nums">{stepCount(plan, s.id, t)}</span>
              </li>
            ))}
          </ul>
          {showGoal && <GoalLine />}
          {fresh.map((n) => (
            <p key={n.id} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 text-sm text-text-primary">
              <span className="font-mono font-bold">{t(NEW_LABEL[n.kind])}</span>
              <span>{n.line}</span>
            </p>
          ))}
          <p className="text-sm text-text-primary" data-testid="plan-tomorrow">
            {t('plan.tomorrow', { summary: planSummaryText(plan.goals, t, plan.shown) })}
          </p>
        </div>
      )}
    </section>
  );
}
