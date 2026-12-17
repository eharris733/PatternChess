import type { DailyPlan, PlanStepId } from '../../hooks/useDailyPlan';
import { useT, type Translator } from '../../i18n/useT';

/** The "Next in today's plan" card: the step's title and its button label. */
export function nextStepCopy(step: PlanStepId, plan: DailyPlan, t: Translator): { title: string; action: string } {
  switch (step) {
    case 'lesson':
      return { title: t('plan.lesson.title'), action: t('plan.lesson.start') };
    case 'train':
      return {
        title: t('plan.train.title', { count: plan.goals.positionsPerDay }),
        action: plan.practiceNext ? t('plan.practiceAhead') : t('common.train'),
      };
    case 'openings':
      return {
        title: t('plan.openings.title', { count: plan.openingsGoal }),
        action: plan.openingsDue > 0 ? t('common.review') : t('plan.practice'),
      };
    case 'endgames':
      return { title: t('plan.endgames.title', { count: plan.endgamesGoal }), action: t('common.play') };
    case 'play':
      return { title: t('plan.play.title', { count: plan.goals.gamesPerDay }), action: t('common.play') };
  }
}

/**
 * "Next in today's plan" with its button. Nothing starts by itself (review
 * round 2: a countdown hid the achievements and rewards that pop up after a
 * step), so the player moves on when they tap.
 */
export function PlanRunNext({
  plan,
  step,
  onGo,
  primary = false,
}: {
  plan: DailyPlan;
  step: PlanStepId;
  onGo: (step: PlanStepId) => void;
  /** The screen's main action (a finished session's summary). */
  primary?: boolean;
}) {
  const t = useT();
  const copy = nextStepCopy(step, plan, t);

  return (
    <div
      className="flex items-center justify-between gap-3 border-2 border-text-primary/15 px-3 py-2 text-left"
      data-testid="complete-next"
    >
      <span className="flex min-w-0 flex-col">
        <span className="label">{t('train.complete.next')}</span>
        <span className="text-sm text-text-primary">{copy.title}</span>
      </span>
      <button
        type="button"
        className={`${primary ? 'btn-primary' : 'btn-outline'} h-9 px-4 text-xs shrink-0 whitespace-nowrap`}
        onClick={() => onGo(step)}
        data-testid="plan-run-go"
      >
        {copy.action}
      </button>
    </div>
  );
}

/**
 * The hand-off between two steps of a plan run (2026-12-16): today's
 * checklist with the finished steps ticked and the next one marked, and one
 * "Start openings"-style button. It waits for the tap (no countdown).
 */
export function PlanHandoff({
  plan,
  step,
  onGo,
}: {
  plan: DailyPlan;
  step: PlanStepId;
  onGo: (step: PlanStepId) => void;
}) {
  const t = useT();
  const copy = nextStepCopy(step, plan, t);

  return (
    <div className="flex flex-col gap-3 text-left" data-testid="complete-next" data-step={step}>
      <h2 className="heading-md text-center">{t('planRun.nextTitle', { step: t(`planRun.step.${step}`) })}</h2>
      <ol className="flex flex-col border-2 border-text-primary" data-testid="handoff-checklist">
        {plan.steps.map((s) => {
          const isNext = s.id === step;
          return (
            <li
              key={s.id}
              className={`flex items-center gap-3 px-3 py-2 border-b border-text-primary/15 last:border-b-0 ${isNext ? 'bg-gold/10' : ''}`}
              data-testid={`handoff-${s.id}`}
              data-done={s.done}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center border-2 ${s.done ? 'border-gold-dark bg-gold-dark text-surface' : 'border-text-primary/40'}`}
                aria-hidden
              >
                {s.done && (
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="3">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="label">{t(`planRun.step.${s.id}`)}</span>
                {isNext ? (
                  <span className="text-sm text-text-primary">{copy.title}</span>
                ) : (
                  s.done && <span className="text-sm text-text-primary">{t('planRun.stepDone')}</span>
                )}
              </span>
              {isNext && <span className="shrink-0 font-mono text-xs uppercase text-gold-dark">{t('planRun.next')}</span>}
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn-primary" onClick={() => onGo(step)} data-testid="plan-run-go">
        {t(`planRun.go.${step}`)}
      </button>
    </div>
  );
}
