// lesson_open copy, Spanish (neutral Latin American, tú). A translation of
// en.ts: same slots and variant ids, same data conditions. Course, lesson
// and creator names come from the catalog as they are (the courses are in
// English); so does the takeaway.

import { v, type VariantPool } from '../variants';
import { countOf, esc } from '../../templates/format';
import type { LessonFacts } from '../../templates/types';
import type { LessonOpenCopy } from './en';

const fit = (s: string, max: number) => (s.length <= max ? s : null);
const M = (n: number) => countOf(n, ['error', 'errores'], 'es');

const subject: VariantPool = [
  v('s1', (d) =>
    d.lesson
      ? fit(`El día ${d.lesson.day} de ${d.lesson.courseTitle} ya está disponible`, 70) ?? `El día ${d.lesson.day} de tu curso ya está disponible`
      : 'Tu siguiente lección ya está disponible',
  ),
  v('s2', (d) => (d.lesson ? fit(`Siguiente lección: ${d.lesson.title}`, 70) : null)),
  v('s3', (d) => (d.lesson ? fit(`${d.lesson.creatorName} sobre ${d.lesson.title}`, 70) : null)),
];

const preheader: VariantPool = [
  v('p1', (d) => (d.lesson ? `${d.lesson.title}, de ${d.lesson.creatorName}.` : 'Una lección corta y luego la misma idea en tus propias partidas.')),
  v('p2', (d) =>
    d.lesson && d.lesson.matchingMistakes > 0 ? `Luego, ${M(d.lesson.matchingMistakes)} de tus propias partidas sobre la misma idea.` : null,
  ),
  v('p3', (d) => (d.lesson ? 'Juégala en el tablero y luego encuentra la misma idea en tus propias partidas.' : null)),
];

const opener: VariantPool = [
  v('o1', (d) =>
    d.lesson
      ? `El día ${d.lesson.day} de <b>${esc(d.lesson.courseTitle)}</b> ya está disponible: <b>${esc(d.lesson.title)}</b>.`
      : 'Tu siguiente lección ya está disponible.',
  ),
  v('o2', (d) =>
    d.lesson && d.lesson.day > 1
      ? `Terminaste el día ${d.lesson.day - 1} de <b>${esc(d.lesson.courseTitle)}</b>, así que el día ${d.lesson.day} está listo: <b>${esc(d.lesson.title)}</b>.`
      : null,
  ),
  v('o3', (d) =>
    d.lesson
      ? `<b>${esc(d.lesson.title)}</b> es lo siguiente en <b>${esc(d.lesson.courseTitle)}</b>${d.lesson.totalDays ? ` (día ${d.lesson.day} de ${d.lesson.totalDays})` : ''}.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'La lección se juega en el tablero junto al video, así que encuentras cada jugada antes de ver la respuesta.'),
  v('c2', () => 'Una lección a la vez es suficiente. La idea se fija cuando te la vuelves a encontrar en tus propias partidas.'),
  v('c3', (d) => (d.streak >= 2 ? `Cuenta para el plan de hoy y para tu racha de ${d.streak} días.` : null)),
];

const SCOPE: Record<NonNullable<LessonFacts['mistakesScope']>, string> = {
  opening: 'en esta apertura',
  pattern: 'con este patrón',
  endgames: 'en estos finales',
  'phase-opening': 'en la apertura',
  'phase-middlegame': 'en el medio juego',
  'phase-endgame': 'en el final',
};

export const lessonOpenEs: LessonOpenCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Lección de hoy',
  cta: (day) => (day ? `Abrir el día ${day}` : 'Abrir la lección'),
  takeaway: (text) => `<b>La idea:</b> ${esc(text)}`,
  mistakes: (n, scope) =>
    `Después de la lección, la misma idea en tus propias partidas: <b>${M(n)}${scope ? ` ${SCOPE[scope]}` : ''}</b> para entrenar.`,
  credit: (name, url) =>
    `Video e ideas de ${url ? `<a href="${esc(url)}" style="color:inherit;">${esc(name)}</a>` : esc(name)} en YouTube.`,
};
