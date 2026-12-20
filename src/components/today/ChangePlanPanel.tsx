import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { clearPlanDone } from '../../hooks/useDailyPlan';
import { useCourseProgress } from '../../hooks/useCourseProgress';
import { useSetCourseFocus } from '../../hooks/useCourses';
import { useSupporter } from '../../hooks/useSupporter';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';
import { AVAILABLE_COURSES, availableCourse } from '../../lib/courses';
import {
  DEFAULT_DAILY_GOALS,
  COMMITMENT_PRESETS,
  FREE_MAX_ENDGAMES,
  FREE_MAX_OPENINGS,
  FREE_MAX_POSITIONS,
  GAMES_PER_DAY_RANGE,
  POSITIONS_PER_DAY_RANGE,
  openingsPerDay,
  playoutsPerDay,
  type DailyGoals,
} from '../../lib/dailyGoal';
import {
  defaultPlanOrder,
  ENDGAMES_PER_DAY_RANGE,
  OPENINGS_PER_DAY_RANGE,
  planOrder,
  stepRemoved,
  type BaseLevel,
  type PlanPrefs,
  type PlanStepId,
} from '../../lib/planPrefs';
import { updateDailyGoals } from '../../services/db/profiles';
import { TutorialOverlay } from '../TutorialOverlay';
import { openSupporterUnlock } from '../../state/supporterUnlockStore';
import { track } from '../../lib/analytics';

/** The goals with a number (the lesson is one a day). */
type CountedStep = Exclude<PlanStepId, 'lesson'>;
type Counts = Record<CountedStep, number>;

const RANGE: Record<CountedStep, { min: number; max: number; free: number; step: number }> = {
  train: { ...POSITIONS_PER_DAY_RANGE, free: FREE_MAX_POSITIONS, step: 5 },
  openings: { ...OPENINGS_PER_DAY_RANGE, free: FREE_MAX_OPENINGS, step: 1 },
  endgames: { ...ENDGAMES_PER_DAY_RANGE, free: FREE_MAX_ENDGAMES, step: 1 },
  play: { min: 1, max: GAMES_PER_DAY_RANGE.max, free: GAMES_PER_DAY_RANGE.max, step: 1 },
};

const STEP_NAME: Record<PlanStepId, MessageKey> = {
  lesson: 'planRun.step.lesson',
  train: 'planRun.step.train',
  openings: 'planRun.step.openings',
  endgames: 'planRun.step.endgames',
  play: 'planRun.step.play',
};

function countsOf(goals: DailyGoals): Counts {
  return {
    train: goals.positionsPerDay,
    openings: openingsPerDay(goals),
    endgames: playoutsPerDay(goals),
    play: Math.max(1, goals.gamesPerDay),
  };
}

/** One press of + or −: blunders move to the next multiple of five, the rest by one. 0 leaves the goal out. */
export function stepCount(id: CountedStep, n: number, by: -1 | 1): number {
  const { max, step } = RANGE[id];
  const next = by > 0 ? (Math.floor(n / step) + 1) * step : (Math.ceil(n / step) - 1) * step;
  return Math.min(max, Math.max(0, next));
}

/**
 * What saving writes. The plan keeps its level's name while every goal the
 * player kept still has that level's number, else it's Custom. `plan` is null
 * when nothing differs from the suggested plan.
 */
export function planToSave(
  order: readonly PlanStepId[],
  counts: Counts,
  suggested: readonly PlanStepId[],
  base: BaseLevel,
): { goals: DailyGoals; plan: PlanPrefs | null } {
  const kept = (id: PlanStepId) => order.includes(id);
  const preset = countsOf({ level: base, ...COMMITMENT_PRESETS[base] });
  const custom = (Object.keys(preset) as CountedStep[]).some((id) => kept(id) && preset[id] !== counts[id]);
  const own = custom ? { openings: counts.openings, endgames: counts.endgames } : {};
  const goals: DailyGoals = {
    level: custom ? 'custom' : base,
    positionsPerDay: counts.train,
    gamesPerDay: kept('play') ? counts.play : 0,
    ...own,
  };
  const sameOrder = order.filter((s) => s !== 'lesson').join() === suggested.filter((s) => s !== 'lesson').join();
  return { goals, plan: sameOrder && !custom ? null : { order: [...order], ...own, base } };
}

const TIPS_KEY = 'pc:plan-editor-tips';
const TIPS = ['drag', 'count'] as const;

function tipsSeen(): boolean {
  try {
    return localStorage.getItem(TIPS_KEY) === 'done';
  } catch {
    return true;
  }
}

/** The list with the goal at `from` moved to `to`. */
export function moveTo(order: readonly PlanStepId[], from: number, to: number): PlanStepId[] {
  const next = [...order];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * "Change my plan" on Today: one row per goal. Drag a row to move it, − and +
 * set how many a day, and 0 leaves the goal out (2026-12-20 feedback: too many
 * buttons). Two tips explain that once per browser. The suggested plan stays
 * one tap away. Time controls live on /profile.
 */
export function ChangePlanPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile, refreshProfile } = useAuth();
  const supporter = useSupporter();
  const course = availableCourse(useCourseProgress().data?.focus);
  const setCourseFocus = useSetCourseFocus();
  const stored = profile?.dailyGoals ?? DEFAULT_DAILY_GOALS;
  const prefs = profile?.planPrefs ?? null;
  const focus = profile?.onboardingAnswers?.focus;
  /** The suggested plan's level. */
  const base: BaseLevel = stored.level !== 'custom' ? stored.level : (prefs?.base ?? 'regular');
  // Every goal has a row: the player's in their order, then the ones left out.
  const [order, setOrder] = useState<PlanStepId[]>(() => [...new Set([...planOrder(prefs, focus), ...defaultPlanOrder(null)])]);
  const [counts, setCounts] = useState<Counts>(() => {
    const own = countsOf(stored);
    for (const id of Object.keys(own) as CountedStep[]) if (stepRemoved(prefs, id)) own[id] = 0;
    if (stored.gamesPerDay === 0) own.play = 0;
    return own;
  });
  const [dropCourse, setDropCourse] = useState(false);
  const lessons = course && !dropCourse ? 1 : 0;
  const rows = order.filter((s) => s !== 'lesson' || AVAILABLE_COURSES.length > 0);
  const countOf = (id: PlanStepId) => (id === 'lesson' ? lessons : counts[id]);
  const kept = rows.filter((id) => countOf(id) > 0);
  const lastGoal = kept.filter((id) => id !== 'lesson').length === 1;

  const resize = (id: PlanStepId, by: -1 | 1) => {
    if (id === 'lesson') {
      if (course) setDropCourse(by < 0);
      else navigate('/courses');
      return;
    }
    const next = stepCount(id, counts[id], by);
    if (by > 0 && next > RANGE[id].free && !supporter.isSupporter) {
      if (supporter.isPending) return;
      openSupporterUnlock({
        item: t('changePlan.bigger'),
        earnHint: t('changePlan.freeMax', { blunders: FREE_MAX_POSITIONS, openings: FREE_MAX_OPENINGS, endgames: FREE_MAX_ENDGAMES }),
      });
      return;
    }
    setCounts({ ...counts, [id]: next });
  };
  const reset = () => {
    setOrder(defaultPlanOrder(focus));
    setCounts(countsOf({ level: base, ...COMMITMENT_PRESETS[base] }));
  };
  const place = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || to === from) return;
    setOrder([...moveTo(rows, from, to), ...order.filter((s) => !rows.includes(s))]);
  };

  const listRef = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; startY: number; dy: number; rowH: number } | null>(null);
  const grab = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const items = listRef.current?.children;
    if (!items || items.length < 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rowH = items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().top;
    setDrag({ from: i, to: i, startY: e.clientY, dy: 0, rowH });
  };
  const dragTo = (e: PointerEvent) => {
    if (!drag) return;
    const dy = Math.max(-drag.from * drag.rowH, Math.min((rows.length - 1 - drag.from) * drag.rowH, e.clientY - drag.startY));
    setDrag({ ...drag, dy, to: drag.from + Math.round(dy / drag.rowH) });
  };
  const drop = () => {
    if (drag) place(drag.from, drag.to);
    setDrag(null);
  };
  const nudge = (i: number) => (e: KeyboardEvent) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    place(i, i + by);
  };
  /** Where a row sits while one is dragged: under the finger, or a place aside. */
  const offset = (i: number): number => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (i > drag.from && i <= drag.to) return -drag.rowH;
    if (i < drag.from && i >= drag.to) return drag.rowH;
    return 0;
  };

  const [tip, setTip] = useState(() => (tipsSeen() ? 0 : 1));
  const endTips = () => {
    setTip(0);
    try {
      localStorage.setItem(TIPS_KEY, 'done');
    } catch {
      // storage blocked: the tips show again next time
    }
  };

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const save = async () => {
    if (!profile) return;
    setSaving(true);
    setError(false);
    try {
      // A goal left out keeps its old number for when it comes back.
      const was = countsOf(stored);
      const full = { ...counts };
      for (const id of Object.keys(full) as CountedStep[]) if (full[id] === 0) full[id] = was[id];
      const planned = order.filter((id) => id === 'lesson' || counts[id] > 0);
      const { goals, plan } = planToSave(planned, full, defaultPlanOrder(focus), base);
      const writes: Promise<unknown>[] = [updateDailyGoals(goals, plan)];
      if (course && dropCourse) writes.push(setCourseFocus.mutateAsync(null));
      await Promise.all(writes);
      clearPlanDone(profile.id);
      track('plan_changed', { level: goals.level, order: kept, ...counts });
      await refreshProfile();
      onClose();
    } catch (e) {
      console.warn('[today] could not change the plan', e);
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const key = 'flex h-12 w-9 sm:w-11 shrink-0 items-center justify-center font-mono text-lg font-bold hover:bg-accent/10 disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <section className="card mx-auto flex w-full max-w-lg flex-col gap-4" data-testid="change-plan">
      <h2 className="heading-md">{t('changePlan.title')}</h2>

      <ul ref={listRef} className="flex flex-col gap-2">
        {rows.map((id, i) => {
          const name = t(STEP_NAME[id]);
          const n = countOf(id);
          const y = offset(i);
          return (
            <li
              key={id}
              className={clsx(
                'flex items-center border-2 bg-surface',
                n > 0 ? 'border-text-primary' : 'border-dashed border-text-primary/40',
                drag?.from === i ? 'relative z-10 shadow-card' : drag && 'transition-transform duration-150',
              )}
              style={y ? { transform: `translateY(${y}px)` } : undefined}
              data-testid={`change-plan-${id}`}
            >
              <button
                type="button"
                className="flex h-12 min-w-0 flex-1 cursor-grab touch-none select-none items-center gap-2 px-2 sm:gap-3 sm:px-3 text-left active:cursor-grabbing"
                aria-label={t('changePlan.move', { goal: name })}
                onPointerDown={grab(i)}
                onPointerMove={dragTo}
                onPointerUp={drop}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={nudge(i)}
                data-testid={`change-plan-${id}-grip`}
              >
                <Grip />
                <span className="truncate font-semibold text-text-primary">{name}</span>
              </button>
              <span className="flex shrink-0 items-center" data-plan-count>
                <button
                  type="button"
                  className={key}
                  disabled={n === 0 || (id !== 'lesson' && lastGoal && stepCount(id, n, -1) === 0)}
                  onClick={() => resize(id, -1)}
                  aria-label={t('changePlan.fewer', { goal: name })}
                >
                  −
                </button>
                <span className="w-8 text-center font-mono font-bold tabular-nums" data-testid={`change-plan-${id}-count`}>
                  {n}
                </span>
                <button
                  type="button"
                  className={key}
                  disabled={id === 'lesson' ? n === 1 : n >= RANGE[id].max}
                  onClick={() => resize(id, 1)}
                  aria-label={t('changePlan.more', { goal: name })}
                >
                  +
                </button>
              </span>
            </li>
          );
        })}
      </ul>

      {error && (
        <p role="alert" className="text-sm text-incorrect">
          {t('changePlan.error')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()} data-testid="change-plan-save">
          {t('common.done')}
        </button>
        <button type="button" className="min-h-11 text-sm text-text-primary underline underline-offset-2" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="min-h-11 text-sm text-text-primary underline underline-offset-2 sm:ml-auto" onClick={reset} data-testid="change-plan-reset">
          {t('changePlan.reset')}
        </button>
      </div>

      {tip > 0 && (
        <TutorialOverlay
          step={tip}
          steps={TIPS.length}
          text={t(`changePlan.tip.${TIPS[tip - 1]}`)}
          getTarget={() =>
            (TIPS[tip - 1] === 'drag'
              ? listRef.current
              : listRef.current?.querySelector<HTMLElement>('[data-plan-count]')) ?? null
          }
          onNext={() => (tip < TIPS.length ? setTip(tip + 1) : endTips())}
          onSkip={endTips}
          testId="plan-tips"
        />
      )}
    </section>
  );
}

function Grip() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="currentColor" aria-hidden="true">
      {[5, 12, 19].map((cy) => (
        <g key={cy}>
          <rect x="7" y={cy - 1.5} width="3" height="3" />
          <rect x="14" y={cy - 1.5} width="3" height="3" />
        </g>
      ))}
    </svg>
  );
}
