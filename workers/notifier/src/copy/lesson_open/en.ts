// lesson_open copy, English (feature 12): the next lesson of the course the
// player follows is open. pool[0] of every slot renders without d.lesson
// (SAMPLE_MINIMAL); the others need it and return null without it.
//
// Slots (subject/preheader plain text; opener/closer HTML, escaped here):
//   subject, preheader, opener, closer
// Fixed: label, cta, takeaway, mistakes, credit.

import { v, type VariantPool } from '../variants';
import { esc } from '../../templates/format';
import type { LessonFacts } from '../../templates/types';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const fit = (s: string, max: number) => (s.length <= max ? s : null);

const subject: VariantPool = [
  v('s1', (d) => (d.lesson ? fit(`Day ${d.lesson.day} of ${d.lesson.courseTitle} is open`, 70) ?? `Day ${d.lesson.day} of your course is open` : 'Your next lesson is open')),
  v('s2', (d) => (d.lesson ? fit(`Next lesson: ${d.lesson.title}`, 70) : null)),
  v('s3', (d) => (d.lesson ? fit(`${d.lesson.creatorName} on ${d.lesson.title}`, 70) : null)),
];

const preheader: VariantPool = [
  v('p1', (d) => (d.lesson ? `${d.lesson.title}, from ${d.lesson.creatorName}.` : 'A short lesson, then the same idea in your own games.')),
  v('p2', (d) =>
    d.lesson && d.lesson.matchingMistakes > 0
      ? `Then ${plural(d.lesson.matchingMistakes, 'mistake')} from your own games on the same idea.`
      : null,
  ),
  v('p3', (d) => (d.lesson ? 'Play it through on the board, then find the same idea in your own games.' : null)),
];

const opener: VariantPool = [
  v('o1', (d) =>
    d.lesson
      ? `Day ${d.lesson.day} of <b>${esc(d.lesson.courseTitle)}</b> is open: <b>${esc(d.lesson.title)}</b>.`
      : 'Your next lesson is open.',
  ),
  v('o2', (d) =>
    d.lesson && d.lesson.day > 1
      ? `You finished day ${d.lesson.day - 1} of <b>${esc(d.lesson.courseTitle)}</b>, so day ${d.lesson.day} is ready: <b>${esc(d.lesson.title)}</b>.`
      : null,
  ),
  v('o3', (d) =>
    d.lesson
      ? `<b>${esc(d.lesson.title)}</b> is next in <b>${esc(d.lesson.courseTitle)}</b>${d.lesson.totalDays ? ` (day ${d.lesson.day} of ${d.lesson.totalDays})` : ''}.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'The lesson plays out on the board next to the clip, so you find each move yourself before the answer shows.'),
  v('c2', () => 'One lesson at a time is plenty. The idea sticks when you meet it again in your own games.'),
  v('c3', (d) => (d.streak >= 2 ? `It counts toward today's plan, and your ${d.streak}-day streak.` : null)),
];

const SCOPE: Record<NonNullable<LessonFacts['mistakesScope']>, string> = {
  opening: 'in this opening',
  pattern: 'with this pattern',
  endgames: 'in these endgames',
  'phase-opening': 'in the opening',
  'phase-middlegame': 'in the middlegame',
  'phase-endgame': 'in the endgame',
};

export const lessonOpenEn = {
  slots: { subject, preheader, opener, closer },
  label: "Today's lesson",
  /** CTA button. */
  cta: (day: number | null) => (day ? `Open day ${day}` : 'Open the lesson'),
  /** HTML: the lesson's one-line takeaway (days 1–2 have one). */
  takeaway: (text: string) => `<b>The idea:</b> ${esc(text)}`,
  /** HTML: what waits after the lesson, from the player's own games. */
  mistakes: (n: number, scope: LessonFacts['mistakesScope']) =>
    `After the lesson, the same idea in your own games: <b>${plural(n, 'mistake')}${scope ? ` ${SCOPE[scope]}` : ''}</b> to drill.`,
  /** HTML: creator credit (the video and the ideas are theirs). */
  credit: (name: string, url: string | undefined) =>
    `Video and ideas by ${url ? `<a href="${esc(url)}" style="color:inherit;">${esc(name)}</a>` : esc(name)} on YouTube.`,
};

export type LessonOpenCopy = typeof lessonOpenEn;
