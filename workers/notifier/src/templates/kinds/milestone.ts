// milestone (feature 7): a first mastered position, a path rung, a
// 7/30/100-day streak, a rare achievement (rules/milestone.ts; data:
// d.milestone from facts/milestones.ts). Sent once per milestone (dedupe
// key). Copy per milestone kind in copy/milestone/<locale>.ts; without
// d.milestone the generic set renders.
import { milestoneCopy } from '../../copy/milestone';
import { pickSlots } from '../../copy/variants';
import type { Block } from '../blocks';
import { layout } from '../layout';
import { hi } from '../format';
import type { EmailData, EmailLinks, LinkKey, RenderedEmail } from '../types';

const TARGET: Record<string, [LinkKey, string]> = {
  'first-mastered': ['other', '/vault?tab=mastered'],
  'path-rung': ['path', '/path'],
  streak: ['train', '/training'],
  'rare-achievement': ['achievements', '/achievements'],
  generic: ['dashboard', '/dashboard'],
};

export function renderMilestone(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = milestoneCopy(d.locale);
  const m = d.milestone;
  const set = m?.kind ?? 'generic';
  const { values: s, variant } = pickSlots('milestone', locale, copy.sets[set], d);
  const [key, path] = TARGET[set];
  const href = key === 'train' ? links.train : key === 'dashboard' ? links.dashboard : links.app(key, path);

  const board: Block[] = m?.position
    ? [
        {
          kind: 'board',
          imageUrl: links.board(m.position.fen, { orientation: m.position.sideToMove }),
          alt: copy.boardAlt,
          caption: copy.boardCaption(m.position),
          fen: m.position.fen,
          href,
        },
      ]
    : [];

  return layout(
    {
      subject: s.subject,
      preheader: s.preheader,
      label: copy.label,
      variant,
      blocks: [
        { kind: 'p', html: hi(d) },
        ...(set === 'streak' ? [{ kind: 'streak' } as Block] : []),
        { kind: 'p', html: s.opener },
        ...board,
        { kind: 'p', html: s.closer },
        { kind: 'cta', label: copy.cta[set], href },
      ],
    },
    d,
    links,
  );
}
