// winback (feature 4): lapsed players, steps at 2, 5, 10 and 21 local days
// after the last training (rules/winback.ts; data: d.winback from
// facts/winback.ts, d.featured from feature 1 on step 2). Each step has its
// own angle and copy pool (copy/winback/<locale>.ts). Steps 1–3 use the
// branded card; step 4 ("should I stop emailing?") is the plain founder-style
// email with a one-click pause (/pause, pause.ts).
import { winbackCopy } from '../../copy/winback';
import { pickSlots } from '../../copy/variants';
import { pauseUrl } from '../../pause';
import { layout } from '../layout';
import { featuredSection } from '../sections/featured';
import { esc, hi } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderWinback(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = winbackCopy(d.locale);
  const step = d.winback?.step ?? 1;
  const { values: s, variant } = pickSlots('winback', locale, copy.steps[step], d);

  if (step === 4) {
    return layout(
      {
        subject: s.subject,
        preheader: s.preheader,
        label: copy.label[4],
        variant,
        style: 'plain',
        blocks: [
          { kind: 'p', html: hi(d) },
          { kind: 'p', html: s.opener },
          { kind: 'p', html: copy.pauseLine(esc(pauseUrl(links))) },
          { kind: 'p', html: copy.keepLine(esc(links.train)) },
          { kind: 'p', html: s.closer },
        ],
      },
      d,
      links,
    );
  }

  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label[step],
      variant,
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'p', html: s.opener },
        ...(step === 2 ? featuredSection(d, links) : []),
        { kind: 'p', html: s.closer },
        { kind: 'cta', label: copy.cta[step], href: links.train },
      ],
    },
    d,
    links,
  );
}
