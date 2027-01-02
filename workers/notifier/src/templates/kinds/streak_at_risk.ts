// streak_at_risk: streak >= 2, trained yesterday, not yet today (rules/streak_at_risk.ts).
// Copy and variants in copy/streak_at_risk/<locale>.ts (feature 11: longest
// streak and the next freeze from d.streakFacts).
import { streakAtRiskCopy } from '../../copy/streak_at_risk';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { featuredSection } from '../sections/featured';
import { recentSection } from '../sections/recent';
import { journeySection } from '../sections/journey';
import { hi, planLine } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderStreakAtRisk(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = streakAtRiskCopy(d.locale);
  const { values: s, variant } = pickSlots('streak_at_risk', locale, copy.slots, d);
  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'streak' },
        { kind: 'p', html: s.opener },
        ...recentSection(d),
        ...featuredSection(d, links),
        { kind: 'p', html: `${copy.planLine(planLine(d))} ${copy.queueLine(d.dueNow)}`.trim() },
        ...journeySection(d),
        { kind: 'cta', label: copy.cta, href: links.train },
      ],
    },
    d,
    links,
  );
}
