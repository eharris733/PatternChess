// streak_at_risk copy, Spanish (neutral Latin American, tú). A translation of
// en.ts: same slots and variant ids, same data conditions. Terms follow the
// app's es catalog: "racha", "protector de racha".

import { v, type VariantPool } from '../variants';
import { countOf } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import type { StreakAtRiskCopy } from './en';

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');
const D = (n: number) => countOf(n, ['día', 'días'], 'es');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

function freezeNote(d: EmailData): string {
  return d.streakFreezes > 0
    ? `Tienes ${countOf(d.streakFreezes, ['protector de racha guardado', 'protectores de racha guardados'], 'es')}, así que saltarte hoy no la corta. Mejor guardarlo para un día en que de verdad lo necesites.`
    : 'Se corta esta noche si no entrenas hoy.';
}

function freezeShort(d: EmailData): string {
  return d.streakFreezes > 0
    ? 'Un protector guardado cubriría hoy. Mejor guardarlo para un día en que de verdad lo necesites.'
    : 'Se corta esta noche si no entrenas hoy.';
}

function toFreeze(d: EmailData): number | null {
  const at = d.streakFacts?.nextFreezeAt;
  return at == null ? null : at - (d.streak + 1);
}

const subject: VariantPool = [
  v('s1', (d) => `Mantén viva tu racha de ${d.streak} días`),
  v('s2', (d) => (d.streakFacts && d.streakFacts.longest <= d.streak && d.streak >= 3 ? `Hoy suma ${d.streak + 1}, tu nuevo récord` : null)),
  v('s3', (d) => (toFreeze(d) === 0 ? 'Entrena hoy y gana un protector de racha' : null)),
  v('s4', (d) => `${d.streak} días y contando`),
  v('s5', (d) => {
    const sf = d.streakFacts;
    const gap = sf ? sf.longest - d.streak : 0;
    return sf && gap > 0 && gap <= 3 ? `A ${D(gap)} de tu racha más larga` : null;
  }),
];

const preheader: VariantPool = [
  v('p1', (d) => `Hoy basta con corregir ${P(d.positionsGoal)}.`),
  v('p2', (d) => {
    const n = toFreeze(d);
    return n != null && n > 0 ? `${countOf(n + 1, ['día más', 'días más'], 'es')} y ganas un protector de racha.` : null;
  }),
  v('p3', () => 'Diez minutos la mantienen viva.'),
];

const opener: VariantPool = [
  v('o1', (d) => `${d.streak} días seguidos. ${freezeNote(d)}`),
  v('o2', (d) => {
    const sf = d.streakFacts;
    if (!sf) return null;
    const best = sf.longest <= d.streak ? ', así que cada día desde ahora es un récord nuevo' : '';
    return `${d.streak} días seguidos. Tu racha más larga es de ${Math.max(sf.longest, d.streak)}${best}. ${freezeShort(d)}`;
  }),
  v('o3', (d) => {
    const n = toFreeze(d);
    if (n == null) return null;
    const freeze =
      n === 0
        ? 'Entrena hoy y ganas un protector de racha.'
        : `Entrena hoy y ${one(n, 'te quedará', 'te quedarán')} ${D(n)} para tu próximo protector de racha.`;
    return `${d.streak} días seguidos. ${freeze} ${freezeShort(d)}`;
  }),
];

export const streakAtRiskEs: StreakAtRiskCopy = {
  slots: { subject, preheader, opener },
  label: 'Tu racha',
  cta: 'Mantener la racha',
  planLine: (plan) => `Plan de hoy: <b>${plan}</b>.`,
  queueLine: (due) => (due > 0 ? `${P(due)} ${one(due, 'te espera', 'te esperan')} en tu cola.` : ''),
};
