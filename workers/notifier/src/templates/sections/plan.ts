// Feature 5: the full plan as a 'plan' block from d.plan, in the player's own
// order (src/lib/planPrefs.ts, like the app's DailyHabitCard), each
// step with today's progress ('0/10 today'), its queue and a tracked link.
// A step with no material (no opening drills, no scenarios, no games goal)
// is left out, as the app leaves idle steps out of the count. Without d.plan
// it returns `fallback` (the kind's own stats rows), so emails are unchanged
// when the plan facts didn't load.
import { planCopy } from '../../copy/plan';
import type { Block, PlanRow } from '../blocks';
import type { EmailData, EmailLinks, PlanStepFacts } from '../types';

export function planRows(d: EmailData, links: EmailLinks): PlanRow[] {
  const p = d.plan;
  if (!p) return [];
  const c = planCopy(d.locale);
  const step = (s: PlanStepFacts) => {
    const today = s.today ?? 0;
    const done = today >= s.goal;
    return { value: done ? c.done : c.progress(today, s.goal), done };
  };
  const build: Record<NonNullable<typeof p.order>[number], () => PlanRow | null> = {
    lesson: () =>
      p.lesson && {
        label: c.lesson.title,
        detail: p.lesson.doneToday ? c.lesson.done(p.lesson.courseTitle) : c.lesson.next(p.lesson.courseTitle, p.lesson.day, p.lesson.title),
        value: p.lesson.doneToday ? c.done : c.progress(0, 1),
        done: !!p.lesson.doneToday,
        href: links.app('lesson', `/courses/${encodeURIComponent(p.lesson.slug)}/${p.lesson.day}`),
      },
    train: () => ({
      label: c.train(p.positions.goal),
      detail: p.positions.due > 0 ? c.inQueue(p.positions.due) : c.queueClear,
      ...step(p.positions),
      href: links.app('train', '/training'),
    }),
    openings: () =>
      p.openings.goal > 0
        ? {
            label: c.openings(p.openings.goal),
            detail: p.openings.due > 0 ? c.inQueue(p.openings.due) : c.queueClear,
            ...step(p.openings),
            href: links.app('openings', '/openings'),
          }
        : null,
    endgames: () =>
      p.endgames.goal > 0
        ? {
            label: c.endgames(p.endgames.goal),
            detail: p.endgames.due > 0 ? c.inQueue(p.endgames.due) : c.queueClear,
            ...step(p.endgames),
            href: links.app('endgames', '/endgames'),
          }
        : null,
    // Games played today aren't known here, so no count: just the goal.
    play: () => (p.games.goal > 0 ? { label: c.play(p.games.goal), value: '' } : null),
  };
  return (p.order ?? (['train', 'openings', 'endgames', 'lesson', 'play'] as const)).flatMap((id) => build[id]() ?? []);
}

export function planSection(d: EmailData, links: EmailLinks, fallback: Block[]): Block[] {
  if (!d.plan) return fallback;
  return [{ kind: 'plan', steps: planRows(d, links) }];
}
