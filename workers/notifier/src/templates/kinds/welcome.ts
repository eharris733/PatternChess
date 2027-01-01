// welcome: a new account (< 2 days), sent at any hour (rules/welcome.ts).
// A personal note from Elliot in the plain layout (feature 13); copy and its
// variants live in copy/welcome/<locale>.ts. Keeps Reply-To: some closers ask
// a question to answer by reply.
import { welcomeCopy } from '../../copy/welcome';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { hi } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function renderWelcome(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = welcomeCopy(d.locale);
  const { values: s, variant } = pickSlots('welcome', locale, copy.slots, d);
  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      style: 'plain',
      blocks: [
        { kind: 'p', html: hi(d) },
        { kind: 'p', html: s.opener },
        { kind: 'p', html: s.how },
        { kind: 'cta', label: copy.cta, href: links.train },
        { kind: 'p', html: copy.discord },
        { kind: 'cta', label: copy.discordCta, href: links.app('discord', '/discord') },
        { kind: 'p', html: s.emails },
        { kind: 'p', html: s.closer },
      ],
    },
    d,
    links,
  );
}
