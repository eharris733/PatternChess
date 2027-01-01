// daily_plan: positions due, not trained today (rules/daily_plan.ts).
// Copy and its variants live in copy/daily_plan/<locale>.ts.
import { dailyPlanCopy } from '../../copy/daily_plan';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { daySection } from '../sections/day';
import { featuredSection } from '../sections/featured';
import { planSection } from '../sections/plan';
import { recentSection } from '../sections/recent';
import { journeySection } from '../sections/journey';
import { hi, num } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderDailyPlan(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = dailyPlanCopy(d.locale);
  const { values: s, variant } = pickSlots('daily_plan', locale, copy.slots, d);
  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'p', html: s.opener },
        ...recentSection(d),
        ...featuredSection(d, links),
        ...planSection(d, links, [
          {
            kind: 'stats',
            rows: [
              [copy.stats.toTrain, String(d.positionsGoal)],
              [copy.stats.due, num(d.dueNow)],
              ...(d.gamesGoal > 0 ? [[copy.stats.games, String(d.gamesGoal)] as [string, string]] : []),
            ],
          },
        ]),
        ...journeySection(d),
        ...daySection(d),
        { kind: 'p', html: s.closer },
        { kind: 'cta', label: copy.cta, href: links.train },
      ],
    },
    d,
    links,
  );
}
