// Feature 5: the full plan as a 'plan' block from d.plan, in the app's order
// (DailyHabitCard: today's lesson → train → openings → endgames → play), each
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
  const rows: PlanRow[] = [];
  if (p.lesson) {
    const l = p.lesson;
    rows.push({
      label: c.lesson.title,
      detail: l.doneToday ? c.lesson.done(l.courseTitle) : c.lesson.next(l.courseTitle, l.day, l.title),
      value: l.doneToday ? c.done : c.progress(0, 1),
      done: !!l.doneToday,
      href: links.app('lesson', `/courses/${encodeURIComponent(l.slug)}/${l.day}`),
    });
  }
  rows.push({
    label: c.train(p.positions.goal),
    detail: p.positions.due > 0 ? c.inQueue(p.positions.due) : c.queueClear,
    ...step(p.positions),
    href: links.app('train', '/training'),
  });
  if (p.openings.goal > 0) {
    rows.push({
      label: c.openings(p.openings.goal),
      detail: p.openings.due > 0 ? c.inQueue(p.openings.due) : c.queueClear,
      ...step(p.openings),
      href: links.app('openings', '/openings'),
    });
  }
  if (p.endgames.goal > 0) {
    rows.push({
      label: c.endgames(p.endgames.goal),
      detail: p.endgames.due > 0 ? c.inQueue(p.endgames.due) : c.queueClear,
      ...step(p.endgames),
      href: links.app('endgames', '/endgames'),
    });
  }
  if (p.games.goal > 0) {
    // Games played today aren't known here, so no count: just the step and its lock.
    rows.push({ label: c.play(p.games.goal), detail: c.playLocked, value: '' });
  }
  return rows;
}

export function planSection(d: EmailData, links: EmailLinks, fallback: Block[]): Block[] {
  if (!d.plan) return fallback;
  return [{ kind: 'plan', steps: planRows(d, links) }];
}
