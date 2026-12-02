// streak_saved copy, Brazilian Portuguese (você). A translation of en.ts:
// same slots and variant ids, same data conditions.

import { v, type VariantPool } from '../variants';
import { countOf, weekdayName } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import { coveredWeekday as coveredWeekdayEn } from './en';
import type { StreakSavedCopy } from './en';

const D = (n: number) => countOf(n, ['dia', 'dias'], 'pt');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

/** The weekday a single freeze covered, with its article: 'no domingo' / 'na segunda-feira'; null exactly when en's is. */
function coveredWeekday(d: EmailData): { on: string; through: string } | null {
  if (!coveredWeekdayEn(d)) return null;
  const [y, m, day] = d.streakFacts!.freezeUsedOn!.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, day - 1)).getUTCDay();
  const iso = dow === 0 ? 7 : dow;
  const name = weekdayName(iso, 'pt');
  const masculine = iso >= 6; // sábado, domingo
  return { on: `${masculine ? 'no' : 'na'} ${name}`, through: `${masculine ? 'ao' : 'à'} ${name}` };
}

const days = (d: EmailData) => Math.max(1, d.streakFacts?.freezeDays ?? 1);
const trainedToday = (d: EmailData) => d.last7[d.last7.length - 1] === true;

const subject: VariantPool = [
  v('s1', (d) => `Um protetor salvou sua sequência de ${d.streak} dias`),
  v('s2', (d) => (coveredWeekday(d) ? `Sua sequência sobreviveu ${coveredWeekday(d)!.through}` : null)),
  v('s3', (d) => `Sequência salva: ${d.streak} dias e contando`),
];

const preheader: VariantPool = [
  v('p1', (d) => (trainedToday(d) ? 'Você já treinou hoje, então ela voltou a crescer.' : 'Treine hoje e a sequência continua crescendo.')),
  v('p2', (d) =>
    d.streakFreezes > 0
      ? `Ainda ${one(d.streakFreezes, 'resta', 'restam')} ${countOf(d.streakFreezes, ['protetor guardado', 'protetores guardados'], 'pt')}.`
      : null,
  ),
  v('p3', (d) => (d.streakFacts?.nextFreezeAt ? `Você ganha o próximo protetor aos ${d.streakFacts.nextFreezeAt} dias.` : null)),
];

const opener: VariantPool = [
  v('o1', (d) =>
    days(d) === 1
      ? 'Você ficou um dia sem treinar, e um protetor de sequência cobriu esse dia.'
      : `Você ficou ${days(d)} dias sem treinar, e ${days(d)} protetores de sequência cobriram esses dias.`,
  ),
  v('o2', (d) => {
    const day = coveredWeekday(d);
    return day
      ? `Você não treinou ${day.on}, e um protetor de sequência cobriu o dia. Sua sequência está em <b>${d.streak} dias</b> e contando.`
      : null;
  }),
  v('o3', (d) =>
    d.streakFacts
      ? `Sua <b>sequência de ${d.streak} dias</b> continua viva: ${days(d) === 1 ? 'um protetor cobriu o dia que você perdeu' : `${days(d)} protetores cobriram os dias que você perdeu`}.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Os protetores existem para os dias em que a vida atrapalha. Este serviu para isso.'),
  v('c2', (d) => {
    const longest = d.streakFacts?.longest;
    if (!longest) return null;
    const gap = longest - d.streak;
    return longest <= d.streak
      ? 'Esta é a sua maior sequência até agora.'
      : `Sua maior sequência é de ${longest} dias. ${one(gap, 'Falta', 'Faltam')} ${D(gap)} para igualá-la.`;
  }),
  v('c3', (d) => (days(d) === 1 ? 'Um dia perdido é só um tropeço. O que conta é o que você faz a seguir.' : null)),
];

export const streakSavedPt: StreakSavedCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Sequência salva',
  cta: 'Manter a sequência',
  status: (d) => {
    const left =
      d.streakFreezes > 0
        ? `${one(d.streakFreezes, 'Resta', 'Restam')} ${countOf(d.streakFreezes, ['protetor', 'protetores'], 'pt')}.`
        : 'Esse era o último.';
    const next = d.streakFacts?.nextFreezeAt ? ` Você ganha o próximo aos ${d.streakFacts.nextFreezeAt} dias.` : '';
    const today = trainedToday(d) ? ' Você já treinou hoje, então ela voltou a crescer.' : ' Treine hoje e a sequência continua.';
    return `${left}${next}${today}`;
  },
};
