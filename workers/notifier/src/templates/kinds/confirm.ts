// confirm: a typed-in contact address waits for confirmation (rules/confirm.ts).
// Copy lives in copy/confirm/<locale>.ts. No Reply-To (feature 13): it's a
// functional email with one job, and replies to it aren't a conversation.
import { confirmCopy } from '../../copy/confirm';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { hi } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderConfirm(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = confirmCopy(d.locale);
  const { values: s, variant } = pickSlots('confirm', locale, copy.slots, d);
  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      replyTo: false,
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'p', html: copy.body },
        { kind: 'p', html: copy.ignore },
        { kind: 'cta', label: copy.cta, href: links.confirm ?? links.settings },
      ],
    },
    d,
    links,
  );
}
