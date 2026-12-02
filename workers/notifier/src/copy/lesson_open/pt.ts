// lesson_open copy, Brazilian Portuguese (você). A translation of en.ts: same
// slots and variant ids, same data conditions. Course, lesson and creator
// names come from the catalog as they are (the courses are in English); so
// does the takeaway.

import { v, type VariantPool } from '../variants';
import { countOf, esc } from '../../templates/format';
import type { LessonFacts } from '../../templates/types';
import type { LessonOpenCopy } from './en';

const fit = (s: string, max: number) => (s.length <= max ? s : null);
const M = (n: number) => countOf(n, ['erro', 'erros'], 'pt');

const subject: VariantPool = [
  v('s1', (d) =>
    d.lesson
      ? fit(`O dia ${d.lesson.day} de ${d.lesson.courseTitle} já está disponível`, 70) ?? `O dia ${d.lesson.day} do seu curso já está disponível`
      : 'Sua próxima lição já está disponível',
  ),
  v('s2', (d) => (d.lesson ? fit(`Próxima lição: ${d.lesson.title}`, 70) : null)),
  v('s3', (d) => (d.lesson ? fit(`${d.lesson.creatorName} sobre ${d.lesson.title}`, 70) : null)),
];

const preheader: VariantPool = [
  v('p1', (d) => (d.lesson ? `${d.lesson.title}, de ${d.lesson.creatorName}.` : 'Uma lição curta e depois a mesma ideia nas suas próprias partidas.')),
  v('p2', (d) =>
    d.lesson && d.lesson.matchingMistakes > 0 ? `Depois, ${M(d.lesson.matchingMistakes)} das suas próprias partidas sobre a mesma ideia.` : null,
  ),
  v('p3', (d) => (d.lesson ? 'Jogue no tabuleiro e depois encontre a mesma ideia nas suas próprias partidas.' : null)),
];

const opener: VariantPool = [
  v('o1', (d) =>
    d.lesson
      ? `O dia ${d.lesson.day} de <b>${esc(d.lesson.courseTitle)}</b> já está disponível: <b>${esc(d.lesson.title)}</b>.`
      : 'Sua próxima lição já está disponível.',
  ),
  v('o2', (d) =>
    d.lesson && d.lesson.day > 1
      ? `Você terminou o dia ${d.lesson.day - 1} de <b>${esc(d.lesson.courseTitle)}</b>, então o dia ${d.lesson.day} está pronto: <b>${esc(d.lesson.title)}</b>.`
      : null,
  ),
  v('o3', (d) =>
    d.lesson
      ? `<b>${esc(d.lesson.title)}</b> é a próxima lição de <b>${esc(d.lesson.courseTitle)}</b>${d.lesson.totalDays ? ` (dia ${d.lesson.day} de ${d.lesson.totalDays})` : ''}.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'A lição acontece no tabuleiro ao lado do vídeo, então você encontra cada lance antes de ver a resposta.'),
  v('c2', () => 'Uma lição por vez é suficiente. A ideia fixa quando você a reencontra nas suas próprias partidas.'),
  v('c3', (d) => (d.streak >= 2 ? `Conta para o plano de hoje e para a sua sequência de ${d.streak} dias.` : null)),
];

const SCOPE: Record<NonNullable<LessonFacts['mistakesScope']>, string> = {
  opening: 'nesta abertura',
  pattern: 'com este padrão',
  endgames: 'nestes finais',
  'phase-opening': 'na abertura',
  'phase-middlegame': 'no meio-jogo',
  'phase-endgame': 'no final',
};

export const lessonOpenPt: LessonOpenCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Lição de hoje',
  cta: (day) => (day ? `Abrir o dia ${day}` : 'Abrir a lição'),
  takeaway: (text) => `<b>A ideia:</b> ${esc(text)}`,
  mistakes: (n, scope) =>
    `Depois da lição, a mesma ideia nas suas próprias partidas: <b>${M(n)}${scope ? ` ${SCOPE[scope]}` : ''}</b> para treinar.`,
  credit: (name, url) =>
    `Vídeo e ideias de ${url ? `<a href="${esc(url)}" style="color:inherit;">${esc(name)}</a>` : esc(name)} no YouTube.`,
};
