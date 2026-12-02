// ready: positions found, never trained (rules/ready.ts). Copy and its
// variants live in copy/ready/<locale>.ts.
import { readyCopy } from '../../copy/ready';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { featuredSection } from '../sections/featured';
import { hi } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderReady(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = readyCopy(d.locale);
  const { values: s, variant } = pickSlots('ready', locale, copy.slots, d);
  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'p', html: s.opener },
        ...featuredSection(d, links),
        { kind: 'p', html: s.closer },
        { kind: 'cta', label: copy.cta, href: links.train },
      ],
    },
    d,
    links,
  );
}
