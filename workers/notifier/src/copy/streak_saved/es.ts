// streak_saved copy, Spanish (neutral Latin American, tú). A translation of
// en.ts: same slots and variant ids, same data conditions.

import { v, type VariantPool } from '../variants';
import { countOf, weekdayName } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import { coveredWeekday as coveredWeekdayEn } from './en';
import type { StreakSavedCopy } from './en';

const D = (n: number) => countOf(n, ['día', 'días'], 'es');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

/** The weekday a single freeze covered ('domingo'); null exactly when en's is. */
function coveredWeekday(d: EmailData): string | null {
  if (!coveredWeekdayEn(d)) return null;
  const [y, m, day] = d.streakFacts!.freezeUsedOn!.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, day - 1)).getUTCDay();
  return weekdayName(dow === 0 ? 7 : dow, 'es');
}

const days = (d: EmailData) => Math.max(1, d.streakFacts?.freezeDays ?? 1);
const trainedToday = (d: EmailData) => d.last7[d.last7.length - 1] === true;

const subject: VariantPool = [
  v('s1', (d) => `Un protector de racha salvó tu racha de ${d.streak} días`),
  v('s2', (d) => (coveredWeekday(d) ? `Tu racha sobrevivió al ${coveredWeekday(d)}` : null)),
  v('s3', (d) => `Racha salvada: ${d.streak} días y contando`),
];

const preheader: VariantPool = [
  v('p1', (d) => (trainedToday(d) ? 'Ya entrenaste hoy, así que vuelve a crecer.' : 'Entrena hoy y la racha sigue creciendo.')),
  v('p2', (d) =>
    d.streakFreezes > 0
      ? `Aún te ${one(d.streakFreezes, 'queda', 'quedan')} ${countOf(d.streakFreezes, ['protector guardado', 'protectores guardados'], 'es')}.`
      : null,
  ),
  v('p3', (d) => (d.streakFacts?.nextFreezeAt ? `Ganas tu próximo protector a los ${d.streakFacts.nextFreezeAt} días.` : null)),
];

const opener: VariantPool = [
  v('o1', (d) =>
    days(d) === 1
      ? 'Te saltaste un día y un protector de racha lo cubrió.'
      : `Te saltaste ${days(d)} días y ${days(d)} protectores de racha los cubrieron.`,
  ),
  v('o2', (d) => {
    const day = coveredWeekday(d);
    return day ? `El ${day} no entrenaste y un protector de racha lo cubrió. Tu racha lleva <b>${d.streak} días</b> y sigue sumando.` : null;
  }),
  v('o3', (d) =>
    d.streakFacts
      ? `Tu <b>racha de ${d.streak} días</b> sigue viva: ${days(d) === 1 ? 'un protector cubrió el día que te saltaste' : `${days(d)} protectores cubrieron los días que te saltaste`}.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Los protectores están para los días en que la vida se cruza en el camino. Para eso era este.'),
  v('c2', (d) => {
    const longest = d.streakFacts?.longest;
    if (!longest) return null;
    const gap = longest - d.streak;
    return longest <= d.streak
      ? 'Es tu racha más larga hasta ahora.'
      : `Tu racha más larga es de ${longest} días. Te ${one(gap, 'falta', 'faltan')} ${D(gap)} para igualarla.`;
  }),
  v('c3', (d) => (days(d) === 1 ? 'Un día perdido es solo un bache. Lo que cuenta es lo que haces a continuación.' : null)),
];

export const streakSavedEs: StreakSavedCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Racha salvada',
  cta: 'Mantener la racha',
  status: (d) => {
    const left =
      d.streakFreezes > 0
        ? `Te ${one(d.streakFreezes, 'queda', 'quedan')} ${countOf(d.streakFreezes, ['protector', 'protectores'], 'es')}.`
        : 'Era el último que tenías.';
    const next = d.streakFacts?.nextFreezeAt ? ` Ganas el siguiente a los ${d.streakFacts.nextFreezeAt} días.` : '';
    const today = trainedToday(d) ? ' Ya entrenaste hoy, así que vuelve a crecer.' : ' Entrena hoy y la racha sigue.';
    return `${left}${next}${today}`;
  },
};
