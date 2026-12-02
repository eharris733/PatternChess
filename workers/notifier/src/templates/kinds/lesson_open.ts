// lesson_open (feature 12): the next lesson of the course the player follows
// is open (rules/lesson_open.ts; data: d.lesson from facts/lesson.ts). Copy
// and its variants: copy/lesson_open/<locale>.ts. The creator is credited
// with a link to their channel (the video and the ideas are theirs).
import { lessonOpenCopy } from '../../copy/lesson_open';
import { pickSlots } from '../../copy/variants';
import { layout } from '../layout';
import { hi } from '../format';
import type { Block } from '../blocks';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

export function lessonPath(slug: string, day: number): string {
  return `/courses/${encodeURIComponent(slug)}/${day}`;
}

export function renderLessonOpen(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = lessonOpenCopy(d.locale);
  const { values: s, variant } = pickSlots('lesson_open', locale, copy.slots, d);
  const l = d.lesson;
  const href = l ? links.app('lesson', lessonPath(l.slug, l.day)) : links.app('course', '/courses');
  const blocks: Block[] = [
    { kind: 'p', html: hi(d) },
    { kind: 'p', html: s.opener },
  ];
  if (l?.takeaway) blocks.push({ kind: 'p', html: copy.takeaway(l.takeaway) });
  if (l && l.matchingMistakes > 0) blocks.push({ kind: 'p', html: copy.mistakes(l.matchingMistakes, l.mistakesScope) });
  blocks.push({ kind: 'cta', label: copy.cta(l?.day ?? null), href });
  blocks.push({ kind: 'p', html: s.closer });
  if (l) blocks.push({ kind: 'p', html: copy.credit(l.creatorName, l.creatorUrl) });
  return layout({ subject: s.subject, preheader: s.preheader, label: copy.label, variant, blocks }, d, links);
}
