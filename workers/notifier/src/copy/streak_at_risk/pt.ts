// streak_at_risk copy, Brazilian Portuguese (você). A translation of en.ts:
// same slots and variant ids, same data conditions. Terms follow the app's
// pt catalog: "sequência", "protetor de sequência".

import { v, type VariantPool } from '../variants';
import { countOf } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import type { StreakAtRiskCopy } from './en';

const P = (n: number) => countOf(n, ['posição', 'posições'], 'pt');
const D = (n: number) => countOf(n, ['dia', 'dias'], 'pt');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

function freezeNote(d: EmailData): string {
  return d.streakFreezes > 0
    ? `Você tem ${countOf(d.streakFreezes, ['protetor de sequência guardado', 'protetores de sequência guardados'], 'pt')}, então perder hoje não acaba com ela. Melhor guardar o protetor para um dia em que você realmente precise.`
    : 'Ela termina hoje à noite se você não treinar.';
}

function freezeShort(d: EmailData): string {
  return d.streakFreezes > 0
    ? 'Um protetor guardado cobriria hoje. Melhor guardá-lo para um dia em que você realmente precise.'
    : 'Ela termina hoje à noite se você não treinar.';
}

function toFreeze(d: EmailData): number | null {
  const at = d.streakFacts?.nextFreezeAt;
  return at == null ? null : at - (d.streak + 1);
}

const subject: VariantPool = [
  v('s1', (d) => `Mantenha viva sua sequência de ${d.streak} dias`),
  v('s2', (d) => (d.streakFacts && d.streakFacts.longest <= d.streak && d.streak >= 3 ? `Hoje são ${d.streak + 1}, seu novo recorde` : null)),
  v('s3', (d) => (toFreeze(d) === 0 ? 'Treine hoje e ganhe um protetor de sequência' : null)),
  v('s4', (d) => `${d.streak} dias e contando`),
  v('s5', (d) => {
    const sf = d.streakFacts;
    const gap = sf ? sf.longest - d.streak : 0;
    return sf && gap > 0 && gap <= 3 ? `A ${D(gap)} da sua maior sequência` : null;
  }),
];

const preheader: VariantPool = [
  v('p1', (d) => `Hoje ${one(d.positionsGoal, 'basta', 'bastam')} ${P(d.positionsGoal)}.`),
  v('p2', (d) => {
    const n = toFreeze(d);
    return n != null && n > 0 ? `Mais ${D(n + 1)} e você ganha um protetor de sequência.` : null;
  }),
  v('p3', () => 'Dez minutos a mantêm viva.'),
];

const opener: VariantPool = [
  v('o1', (d) => `${d.streak} dias seguidos. ${freezeNote(d)}`),
  v('o2', (d) => {
    const sf = d.streakFacts;
    if (!sf) return null;
    const best = sf.longest <= d.streak ? ', então cada dia daqui em diante é um recorde novo' : '';
    return `${d.streak} dias seguidos. Sua maior sequência é de ${Math.max(sf.longest, d.streak)}${best}. ${freezeShort(d)}`;
  }),
  v('o3', (d) => {
    const n = toFreeze(d);
    if (n == null) return null;
    const freeze =
      n === 0
        ? 'Treine hoje e você ganha um protetor de sequência.'
        : `Treine hoje e ${one(n, 'faltará', 'faltarão')} ${D(n)} para o próximo protetor de sequência.`;
    return `${d.streak} dias seguidos. ${freeze} ${freezeShort(d)}`;
  }),
];

export const streakAtRiskPt: StreakAtRiskCopy = {
  slots: { subject, preheader, opener },
  label: 'Sua sequência',
  cta: 'Manter a sequência',
  planLine: (plan) => `Plano de hoje: <b>${plan}</b>.`,
  queueLine: (due) => (due > 0 ? `${P(due)} ${one(due, 'espera', 'esperam')} por você na sua fila.` : ''),
};
