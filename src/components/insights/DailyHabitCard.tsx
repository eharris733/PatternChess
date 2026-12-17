import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { useDailyPlan, type PlanStepId } from '../../hooks/useDailyPlan';
import { COMMITMENT_LABEL } from '../../lib/dailyGoal';
import { middleStepOrder } from '../../lib/planBuild';
import { useSyncStore } from '../../state/syncStore';
import { streakNoticeText, useStreakNoticeStore } from '../../state/streakNoticeStore';
import { CheckIcon } from '../icons/CheckIcon';
import { LockIcon } from '../icons/LockIcon';
import { SnowflakeIcon } from '../icons/SnowflakeIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { Skeleton } from '../Skeleton';
import { useAuth } from '../../auth/useAuth';
import { useLabel, useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { useQuotaGuard } from '../../hooks/useDailyQuota';
import { usePlanStepStart } from '../../hooks/usePlanStepStart';
import { DailyLimitCountdown } from '../supporter/DailyLimitCountdown';
import { useBotProgress } from '../../hooks/useBotProgress';
import { useContentReady } from '../../hooks/useContentReady';
import { UpdatingLine } from '../UpdatingLine';
import { nextOpponent } from '../../bots/pathways';
import { PlanDoneSummary } from '../today/PlanDoneSummary';

/** Placeholder row shown while the endgame scenario scan is still running, so
 * the endgame step reserves its space instead of popping in after the Train
 * step has already rendered. */
function PlanStepSkeleton() {
  return (
    <li className="flex items-center gap-3 py-3" data-plan-step aria-hidden>
      <Skeleton className="h-6 w-6 shrink-0" />
      <Skeleton className="h-4 w-4 shrink-0" />
      <span className="flex-1 min-w-0">
        <Skeleton className="h-4 w-32" />
      </span>
      <Skeleton className="h-4 w-10 shrink-0" />
      <Skeleton className="h-9 w-16 shrink-0" />
    </li>
  );
}

const STEP_KEY: Record<PlanStepId, MessageKey> = {
  lesson: 'planRun.step.lesson',
  train: 'planRun.step.train',
  openings: 'planRun.step.openings',
  endgames: 'planRun.step.endgames',
  play: 'planRun.step.play',
};

const STEP_QUOTA: Partial<Record<PlanStepId, 'positions' | 'openings' | 'endgames'>> = {
  train: 'positions',
  openings: 'openings',
  endgames: 'endgames',
};

/**
 * Today's plan (2026-12-16 review, item 4): a checklist in plan order
 * ((Lesson →) Blunders → Openings → Endgames → Play, the middle two in the
 * order of the onboarding focus picks) and ONE button that starts the next
 * unfinished step as a plan run. Each row opens its own step too (a finished
 * one is extra practice there). Play stays locked until the rest is done; a
 * step with no material yet is idle and never blocks. Once everything is done
 * the card folds into `PlanDoneSummary`; Today then offers Explore and
 * "Change my plan" below it.
 */
export function DailyHabitCard() {
  const t = useT();
  const label = useLabel();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const plan = useDailyPlan();
  const { quota, guard } = useQuotaGuard();
  const syncing = useSyncStore((s) =>
    Object.values(s.providers).some((p) => p.phase === 'fetching' || p.phase === 'inserting' || p.phase === 'analyzing'),
  );
  const triggerSync = useSyncStore((s) => s.triggerNow);
  const notice = useStreakNoticeStore((s) => s.notice);
  const clearNotice = useStreakNoticeStore((s) => s.clear);
  const botProgress = useBotProgress();
  const nextVillain = nextOpponent(new Set(botProgress.data?.beaten ?? []));
  const startStep = usePlanStepStart(plan);
  useContentReady('today', !plan.drillsPending && !plan.restPending, plan.refreshing);

  if (plan.drillsPending) {
    return (
      <section className="card flex flex-col gap-4" aria-busy="true">
        <header className="flex items-baseline justify-between">
          <span className="label">{t('plan.title')}</span>
          <Skeleton className="h-3 w-20" />
        </header>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </section>
    );
  }

  if (plan.allDone) return <PlanDoneSummary plan={plan} />;

  const { goals } = plan;
  // Free players' daily limits: a used-up step shows its countdown and opens the sheet.
  const lockedUntil = (id: PlanStepId) => {
    const kind = STEP_QUOTA[id];
    return kind && quota[kind].locked ? quota.resetsAt : null;
  };
  const open = (id: PlanStepId, done: boolean) => {
    const kind = STEP_QUOTA[id];
    if (kind && !guard(kind)) return;
    if (!done) return startStep(id);
    // A finished step: more of it, outside the plan.
    if (id === 'train') navigate('/training');
    else if (id === 'openings') navigate('/openings');
    else if (id === 'endgames') navigate('/endgames');
    else startStep(id);
  };

  const lessonDetail = !plan.lessonCourse
    ? null
    : plan.lessonDoneToday
      ? t('plan.lesson.done', { course: plan.lessonCourse.title })
      : plan.lessonNext
        ? t('plan.lesson.next', {
            course: plan.lessonCourse.title,
            day: plan.lessonNext.day,
            lesson: plan.lessonCourse.days[plan.lessonNext.day - 1].title,
          })
        : null;

  type Row = { id: PlanStepId; done: number; goal: number; detail: React.ReactNode; extra?: React.ReactNode; idle?: boolean; pending?: boolean; locked?: boolean };
  const middle: Row[] = middleStepOrder(profile?.onboardingAnswers?.focus).map((id) =>
    id === 'openings'
      ? {
          id,
          done: plan.openingsToday,
          goal: plan.openingsGoal,
          pending: plan.openingsPending,
          idle: plan.openingsIdle,
          detail: plan.openingsIdle ? t('plan.noneYet') : plan.openingsDue > 0 ? t('plan.inQueue', { count: plan.openingsDue }) : null,
        }
      : {
          id,
          done: plan.playoutsToday,
          goal: plan.endgamesGoal,
          pending: plan.scenariosPending,
          idle: plan.endgamesIdle,
          detail: plan.endgamesIdle ? t('plan.noneYet') : plan.playoutsDue > 0 ? t('plan.inQueue', { count: plan.playoutsDue }) : null,
        },
  );
  const rows: Row[] = [
    ...(plan.lessonPending
      ? [{ id: 'lesson' as const, done: 0, goal: 1, detail: null, pending: true }]
      : plan.showLesson && plan.lessonCourse && plan.lessonTarget
        ? [{ id: 'lesson' as const, done: plan.lessonDoneToday ? 1 : 0, goal: 1, detail: lessonDetail }]
        : []),
    {
      id: 'train',
      done: plan.drillsToday,
      goal: goals.positionsPerDay,
      pending: plan.trainPending,
      idle: plan.trainIdle && plan.drillsToday === 0,
      detail: plan.trainIdle && plan.drillsToday === 0 ? t('plan.noneYet') : plan.dueCount > 0 ? t('plan.inQueue', { count: plan.dueCount }) : null,
    },
    ...middle,
    ...(plan.showPlay && profile
      ? [
          {
            id: 'play' as const,
            done: plan.gamesToday,
            goal: goals.gamesPerDay,
            pending: plan.gamesTodayPending,
            locked: plan.playLocked,
            detail: plan.playLocked ? (
              t('plan.play.locked')
            ) : (
              <>
                {nextVillain && <span data-testid="play-next-villain">{t('plan.play.vs', { name: nextVillain.name })} </span>}
                {plan.play.length > 0 && syncing && t('plan.play.checking')}
              </>
            ),
            // Its own button beside the row: never nested in the row's.
            extra:
              !plan.playLocked && plan.play.length > 0 && !syncing ? (
                <button
                  type="button"
                  className="text-xs underline underline-offset-2 hover:text-gold-dark"
                  onClick={() => void triggerSync(profile)}
                  data-testid="check-new-games"
                >
                  {t('plan.play.check')}
                </button>
              ) : null,
          },
        ]
      : []),
  ];
  const next = plan.nextStep;

  return (
    <section className="card flex flex-col gap-3" data-testid="daily-plan">
      <header className="flex items-baseline justify-between">
        <span className="label" data-testid="commitment-level">
          {t('plan.titleLevel', { level: label('commitment', goals.level, COMMITMENT_LABEL[goals.level]) })}
        </span>
        {plan.restPending ? (
          <Skeleton className="h-3 w-20" />
        ) : (
          <span className="font-mono text-xs tabular-nums text-text-primary" data-testid="plan-progress">
            {plan.stepsDone}/{plan.stepsTotal}
          </span>
        )}
      </header>
      <UpdatingLine active={plan.refreshing} />

      {notice && (
        <div className="flex items-start gap-2 border-2 border-accent/40 bg-accent/10 px-3 py-2 text-sm" role="status">
          <SnowflakeIcon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <span className="flex-1 text-text-primary">{streakNoticeText(notice, t)}</span>
          <button type="button" onClick={clearNotice} aria-label={t('common.dismiss')} className="shrink-0 text-text-primary">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {rows.map((r) =>
          r.pending ? (
            <PlanStepSkeleton key={r.id} />
          ) : (
            <PlanRow
              key={r.id}
              id={r.id}
              title={t(STEP_KEY[r.id])}
              detail={r.detail}
              extra={r.extra}
              done={r.done}
              goal={r.goal}
              idle={!!r.idle}
              locked={!!r.locked}
              isNext={r.id === next}
              limitResetsAt={lockedUntil(r.id)}
              onOpen={() => open(r.id, !r.idle && r.done >= r.goal)}
            />
          ),
        )}
      </ul>

      {!plan.restPending && next && (
        <button
          type="button"
          className="btn-primary w-full gap-1.5"
          data-testid="plan-start"
          onClick={() => open(next, false)}
        >
          {lockedUntil(next) != null && <LockIcon className="h-3.5 w-3.5" />}
          {t(`planRun.go.${next}` as MessageKey)}
        </button>
      )}
    </section>
  );
}

function PlanRow({
  id,
  title,
  detail,
  extra,
  done,
  goal,
  idle,
  locked,
  isNext,
  limitResetsAt,
  onOpen,
}: {
  id: PlanStepId;
  title: string;
  detail: React.ReactNode;
  extra?: React.ReactNode;
  done: number;
  goal: number;
  idle: boolean;
  locked: boolean;
  isNext: boolean;
  limitResetsAt: number | null;
  onOpen: () => void;
}) {
  const t = useT();
  const complete = !idle && done >= goal;
  const blocked = locked && !complete;
  const state = blocked ? 'locked' : complete ? 'done' : idle ? 'idle' : 'open';
  return (
    <li
      data-plan-step
      data-testid={`plan-step-${id}`}
      data-state={state}
      className={clsx(
        'flex items-center border-2 bg-surface transition-colors',
        isNext ? 'border-gold-dark shadow-[inset_0_0_0_1px_rgb(var(--accent))]' : 'border-text-primary/20',
        blocked && 'opacity-60',
      )}
    >
      <button
        type="button"
        disabled={blocked}
        onClick={onOpen}
        className={clsx(
          'flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left',
          blocked ? 'cursor-default' : 'hover:bg-accent/10',
        )}
        data-testid={`plan-step-${id}-open`}
      >
        <span
          className={clsx(
            'flex h-7 min-w-[2.75rem] shrink-0 items-center justify-center font-mono text-sm font-bold tabular-nums',
            complete ? 'text-correct' : 'text-gold-dark',
          )}
          data-testid={`plan-step-${id}-count`}
        >
          {blocked ? (
            <LockIcon className="h-4 w-4 text-text-primary" />
          ) : complete ? (
            <CheckIcon className="h-5 w-5" />
          ) : idle ? null : (
            `${Math.min(done, goal)}/${goal}`
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-text-primary">{title}</span>
          {limitResetsAt != null ? (
            <DailyLimitCountdown resetsAt={limitResetsAt} className="mt-0.5" testId={`plan-step-${id}-unlocks`} />
          ) : complete ? (
            <span className="block text-xs text-text-primary">{id === 'lesson' && detail ? detail : t('planRun.stepDone')}</span>
          ) : (
            detail && <span className="block text-xs text-text-primary">{detail}</span>
          )}
        </span>
        {isNext && <span className="shrink-0 font-mono text-xs font-bold text-gold-dark">{t('planRun.nextTag')}</span>}
      </button>
      {extra && <span className="shrink-0 pr-3">{extra}</span>}
    </li>
  );
}
