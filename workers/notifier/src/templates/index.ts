// renderEmail: one renderer per kind (templates/kinds/<kind>.ts).
import { renderLocale } from '../copy/translated';
import { renderConfirm } from './kinds/confirm';
import { renderDailyPlan } from './kinds/daily_plan';
import { renderLessonOpen } from './kinds/lesson_open';
import { renderMilestone } from './kinds/milestone';
import { renderReady } from './kinds/ready';
import { renderStreakAtRisk } from './kinds/streak_at_risk';
import { renderStreakSaved } from './kinds/streak_saved';
import { renderWeeklyReport } from './kinds/weekly_report';
import { renderWelcome } from './kinds/welcome';
import { renderWinback } from './kinds/winback';
import type { EmailData, EmailKind, EmailLinks, RenderedEmail } from './types';

export type KindRenderer = (d: EmailData, links: EmailLinks) => RenderedEmail;

export const RENDERERS: Record<EmailKind, KindRenderer> = {
  welcome: renderWelcome,
  ready: renderReady,
  streak_at_risk: renderStreakAtRisk,
  daily_plan: renderDailyPlan,
  weekly_report: renderWeeklyReport,
  confirm: renderConfirm,
  winback: renderWinback,
  milestone: renderMilestone,
  streak_saved: renderStreakSaved,
  lesson_open: renderLessonOpen,
};

/**
 * Renders `kind` for this player. The email is written in d.locale only when
 * that kind is translated (copy/translated.ts); otherwise the whole email,
 * greeting and footer included, is English.
 */
export function renderEmail(kind: EmailKind, d: EmailData, links: EmailLinks): RenderedEmail {
  const locale = renderLocale(kind, d.locale);
  return RENDERERS[kind](locale === d.locale ? d : { ...d, locale }, links);
}
