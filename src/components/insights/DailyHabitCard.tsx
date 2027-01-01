import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RentWaitingLine } from './RentWaitingLine';
import { useDailyGoldClaim } from '../../hooks/useDailyGold';
import { useRentClaim } from '../../hooks/useJourney';
import clsx from 'clsx';
import { useDailyPlan, type PlanStepId } from '../../hooks/useDailyPlan';
import { useSyncStore } from '../../state/syncStore';
import { streakNoticeText, useStreakNoticeStore } from '../../state/streakNoticeStore';
import { BishopmanIcon } from '../icons/BishopmanIcon';
import { CourseIcon } from '../icons/CourseIcon';
import { EndgameIcon } from '../icons/EndgameIcon';
import { OpeningIcon } from '../icons/OpeningIcon';
import { TrainIcon } from '../icons/TrainIcon';
import { LockIcon } from '../icons/LockIcon';
import { SnowflakeIcon } from '../icons/SnowflakeIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { Skeleton } from '../Skeleton';
import { useAuth } from '../../auth/useAuth';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { useQuotaGuard } from '../../hooks/useDailyQuota';
import { usePlanStepStart } from '../../hooks/usePlanStepStart';
import { DailyLimitCountdown } from '../supporter/DailyLimitCountdown';
import { useSetCourseFocus } from '../../hooks/useCourses';
import { useContentReady } from '../../hooks/useContentReady';
import { UpdatingLine } from '../UpdatingLine';
import { PlanDoneSummary } from '../today/PlanDoneSummary';

/** Holds a step's row while its count loads, so nothing pops in. */
function PlanStepSkeleton() {
  return (
    <li className="flex min-h-[3.25rem] items-center gap-3 px-4" data-plan-step aria-hidden>
      <Skeleton className="h-6 w-6 shrink-0" />
      <Skeleton className="h-4 w-28" />
      <Skeleton className="ml-auto h-4 w-14 shrink-0" />
    </li>
  );
}

const STEP_ICON: Record<PlanStepId, (p: { className?: string }) => React.ReactNode> = {
  lesson: CourseIcon,
  train: TrainIcon,
  openings: OpeningIcon,
  endgames: EndgameIcon,
  play: BishopmanIcon,
};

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
 * Today's workout (2026-12-19, the "Rows" dashboard): the player's goals in
 * their own order (src/lib/planPrefs.ts), one plain row each with its count,
 * each startable at any time, and ONE button that starts the next unfinished
 * goal as a plan run (a finished one is extra practice). A goal with no
 * material yet is idle and never blocks. Once everything is done the panel
 * folds into `PlanDoneSummary`.
 */
export function DailyHabitCard({ onChangePlan }: { onChangePlan?: () => void } = {}) {
  const t = useT();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const plan = useDailyPlan();
  useDailyGoldClaim(plan.allDone);
  useRentClaim(plan.drillsToday > 0);
  const { quota, guard } = useQuotaGuard();
  const syncing = useSyncStore((s) =>
    Object.values(s.providers).some((p) => p.phase === 'fetching' || p.phase === 'inserting' || p.phase === 'analyzing'),
  );
  const triggerSync = useSyncStore((s) => s.triggerNow);
  const notice = useStreakNoticeStore((s) => s.notice);
  const clearNotice = useStreakNoticeStore((s) => s.clear);
  const startStep = usePlanStepStart(plan);
  const setCourseFocus = useSetCourseFocus();
  // The × takes the course off the plan with an undo for a few seconds (audit 4.14).
  const [removedCourse, setRemovedCourse] = useState<{ slug: string; title: string } | null>(null);
  useEffect(() => {
    if (!removedCourse) return;
    const id = window.setTimeout(() => setRemovedCourse(null), 8000);
    return () => window.clearTimeout(id);
  }, [removedCourse]);
  const removeCourse = () => {
    const c = plan.lessonCourse;
    if (c) setRemovedCourse({ slug: c.slug, title: c.title });
    setCourseFocus.mutate(null);
  };
  useContentReady('today', !plan.drillsPending && !plan.restPending, plan.refreshing);

  if (plan.drillsPending) {
    return (
      <section className="flex flex-col gap-2" aria-busy="true">
        <h2 className="heading-md">{t('plan.title')}</h2>
        <ul className="panel panel-rows">
          {[0, 1, 2, 3].map((i) => (
            <PlanStepSkeleton key={i} />
          ))}
        </ul>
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

  type Row = { id: PlanStepId; done: number; goal: number; detail?: React.ReactNode; idle?: boolean; pending?: boolean };
  const rowFor = (id: PlanStepId): Row | null => {
    switch (id) {
      case 'train':
        return {
          id,
          done: plan.drillsToday,
          goal: goals.positionsPerDay,
          pending: plan.trainPending,
          idle: plan.trainIdle && plan.drillsToday === 0,
        };
      case 'openings':
        return { id, done: plan.openingsToday, goal: plan.openingsGoal, pending: plan.openingsPending, idle: plan.openingsIdle };
      case 'endgames':
        return { id, done: plan.playoutsToday, goal: plan.endgamesGoal, pending: plan.scenariosPending, idle: plan.endgamesIdle };
      case 'lesson':
        return plan.lessonPending || !plan.lessonTarget
          ? null
          : {
              id,
              done: plan.lessonDoneToday ? 1 : 0,
              goal: 1,
              detail: (
                <>
                  {lessonDetail}
                  {!plan.lessonDoneToday && plan.lessonPlace && (
                    <span className="block tabular-nums" data-testid="plan-lesson-moves">
                      {t('plan.lesson.moves', { found: plan.lessonPlace.found, total: plan.lessonPlace.total })}
                    </span>
                  )}
                </>
              ),
            };
      case 'play':
        return !profile ? null : { id, done: plan.gamesToday, goal: goals.gamesPerDay, pending: plan.gamesTodayPending };
    }
  };
  const rows: Row[] = plan.shown.flatMap((id) => rowFor(id) ?? []);
  const next = plan.nextStep;
  // Anything done today: the button picks the workout up again.
  const started = rows.some((r) => !r.pending && r.done > 0);

  return (
    <section className="flex flex-col gap-3" data-testid="daily-plan">
      <h2 className="heading-md -mb-1">{t('plan.title')}</h2>
      <UpdatingLine active={plan.refreshing} />
      <RentWaitingLine today={plan.today} trainedToday={plan.drillsToday > 0} />

      {notice && (
        <div className="flex items-start gap-2 border-2 border-accent/40 bg-accent/10 px-4 py-3 text-sm" role="status">
          <SnowflakeIcon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <span className="flex-1 text-text-primary">{streakNoticeText(notice, t)}</span>
          <button type="button" onClick={clearNotice} aria-label={t('common.dismiss')} className="shrink-0 text-text-primary">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
      )}

      <ul className="panel panel-rows">
        {rows.map((r) =>
          r.pending ? (
            <PlanStepSkeleton key={r.id} />
          ) : (
            <PlanRow
              key={r.id}
              id={r.id}
              title={t(STEP_KEY[r.id])}
              detail={r.detail}
              done={r.done}
              goal={r.goal}
              idle={!!r.idle}
              isNext={r.id === next}
              limitResetsAt={!r.idle && r.done >= r.goal ? null : lockedUntil(r.id)}
              onOpen={() => open(r.id, !r.idle && r.done >= r.goal)}
              onRemove={r.id === 'lesson' && plan.showLesson ? removeCourse : undefined}
              removing={setCourseFocus.isPending}
            />
          ),
        )}
      </ul>
      {removedCourse && !plan.showLesson && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-primary" role="status" data-testid="plan-course-removed">
          <span>{t('plan.lesson.removed', { course: removedCourse.title })}</span>
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            disabled={setCourseFocus.isPending}
            onClick={() => {
              setCourseFocus.mutate(removedCourse.slug);
              setRemovedCourse(null);
            }}
            data-testid="plan-course-undo"
          >
            {t('plan.lesson.undo')}
          </button>
        </p>
      )}

      {!plan.restPending && next && (
        <button
          type="button"
          className="btn-primary w-full gap-1.5"
          data-testid="plan-start"
          onClick={() => open(next, false)}
        >
          {lockedUntil(next) != null && <LockIcon className="h-3.5 w-3.5" />}
          {started && next !== 'play'
            ? t('plan.continue', { step: t(STEP_KEY[next]).toLocaleLowerCase(t.locale) })
            : t(`planRun.go.${next}` as MessageKey)}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-x-5">
        {onChangePlan && <ChangePlanLink onClick={onChangePlan} />}
        {profile && plan.shown.includes('play') && plan.play.length > 0 &&
          (syncing ? (
            <span className="text-sm text-text-primary">{t('plan.play.checking')}</span>
          ) : (
            <button type="button" className={LINK} onClick={() => void triggerSync(profile)} data-testid="check-new-games">
              {t('plan.play.check')}
            </button>
          ))}
      </div>
    </section>
  );
}

const LINK = 'min-h-11 text-sm text-text-primary underline underline-offset-2 hover:text-gold-dark';

export function ChangePlanLink({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className={LINK}
      onClick={onClick}
      data-testid="change-plan-open"
    >
      {t('changePlan.open')}
    </button>
  );
}

function PlanRow({
  id,
  title,
  detail,
  done,
  goal,
  idle,
  isNext,
  limitResetsAt,
  onOpen,
  onRemove,
  removing,
}: {
  id: PlanStepId;
  title: string;
  detail: React.ReactNode;
  done: number;
  goal: number;
  idle: boolean;
  isNext: boolean;
  limitResetsAt: number | null;
  onOpen: () => void;
  /** The lesson step: take the course out of the plan, right on its row. */
  onRemove?: () => void;
  removing?: boolean;
}) {
  const t = useT();
  const complete = !idle && done >= goal;
  const Icon = STEP_ICON[id];
  return (
    <li
      data-plan-step
      data-testid={`plan-step-${id}`}
      data-state={complete ? 'done' : idle ? 'idle' : 'open'}
      className={clsx(onRemove && 'flex items-stretch')}
    >
      <button
        type="button"
        onClick={onOpen}
        className={clsx('panel-row', isNext && 'bg-accent/15 shadow-[inset_3px_0_0_rgb(var(--accent))]')}
        data-testid={`plan-step-${id}-open`}
      >
        <Icon className="h-6 w-6 shrink-0 text-gold-dark" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          {limitResetsAt != null ? (
            <DailyLimitCountdown resetsAt={limitResetsAt} className="mt-0.5" testId={`plan-step-${id}-unlocks`} />
          ) : (
            detail && <span className="block text-sm">{detail}</span>
          )}
        </span>
        <span
          className={clsx('shrink-0 font-mono text-sm font-bold tabular-nums', complete && 'text-correct')}
          data-testid={`plan-step-${id}-count`}
        >
          {complete ? t('planRun.stepDone') : idle ? t('plan.noneYet') : t('plan.countOf', { done: Math.min(done, goal), goal })}
        </span>
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={removing}
          aria-label={t('plan.lesson.removeShort')}
          title={t('plan.lesson.removeShort')}
          className="flex w-11 shrink-0 items-center justify-center border-l border-text-primary/15 text-text-primary transition-colors hover:bg-incorrect/10 hover:text-incorrect disabled:opacity-50"
          data-testid="plan-remove-course"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}
