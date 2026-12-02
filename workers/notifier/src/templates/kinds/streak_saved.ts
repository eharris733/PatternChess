// streak_saved (feature 11): "a streak freeze kept your streak", the day
// after freezes were spent (rules/streak_saved.ts; data: d.streakFacts from
// facts/streak.ts). Copy and variants in copy/streak_saved/<locale>.ts.
import { streakSavedCopy } from '../../copy/streak_saved';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { hi } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderStreakSaved(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = streakSavedCopy(d.locale);
  const { values: s, variant } = pickSlots('streak_saved', locale, copy.slots, d);
  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'streak' },
        { kind: 'p', html: `${s.opener} ${copy.status(d)}` },
        { kind: 'p', html: s.closer },
        { kind: 'cta', label: copy.cta, href: links.train },
      ],
    },
    d,
    links,
  );
}
