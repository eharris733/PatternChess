// milestone copy, Spanish (neutral Latin American, tú). A translation of
// en.ts: same sets, slots and variant ids, same data conditions. Achievement
// titles and descriptions come from the app as they are (the app's
// achievements are English-only for now). Terms follow the app's es
// catalog: "dominada", "camino", "peldaño", "logros", "racha".

import { v, type VariantPool } from '../variants';
import { countOf, esc } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import type { MilestoneCopy } from './en';

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

const m = (d: EmailData) => d.milestone;
const count = (d: EmailData, fallback: number) => m(d)?.count ?? fallback;
/** As the app's rarityLabel: '12%', '2,5%'. */
const pct = (p: number) => `${(p >= 10 ? Math.round(p) : Math.round(p * 10) / 10).toLocaleString('es')}%`;
/** Sentence start: 'El 12%' / 'Menos del 1%'. */
const The = (p: number) => (p < 1 ? 'Menos del 1%' : `El ${pct(p)}`);
/** After a noun: 'solo el 2,5%' / 'menos del 1%'. */
const only = (p: number) => (p < 1 ? 'menos del 1%' : `solo el ${pct(p)}`);
const Only = (p: number) => (p < 1 ? 'Menos del 1%' : `Solo el ${pct(p)}`);
const rarity = (d: EmailData) => (m(d)?.rarityPct != null && m(d)!.rarityPct! > 0 ? m(d)!.rarityPct! : null);

function streakLine(n: number): string {
  if (n >= 100) return 'Cien días. Es un hábito que la mayoría de los jugadores nunca llega a construir.';
  if (n >= 30) return 'Un mes apareciendo cada día. Los patrones que ves tan seguido se vuelven reflejos.';
  return 'Una semana completa. Más o menos ahora, entrenar empieza a sentirse parte del día.';
}

const firstMastered = {
  subject: [
    v('sm1', () => 'Tu primera posición dominada'),
    v('sm2', (d) => (m(d)?.position ? `Jugada ${m(d)!.position!.moveNumber}, ${m(d)!.position!.playedSan}: dominada` : null)),
    v('sm3', () => 'Una posición de tus partidas ya está dominada'),
  ] as VariantPool,
  preheader: [
    v('pm1', () => 'Resuelta al primer intento en cuatro repasos seguidos, cada vez más espaciados.'),
    v('pm2', () => 'La primera de muchas. Esa ya es tuya.'),
  ] as VariantPool,
  opener: [
    v('om1', () =>
      'Dominaste tu primera posición: cuatro aciertos seguidos al primer intento, cada repaso más espaciado que el anterior. Así funciona el método.',
    ),
    v('om2', (d) => {
      const p = m(d)?.position;
      if (!p) return null;
      const opening = p.openingName ? ` (${esc(p.openingName)})` : '';
      return `En la jugada ${p.moveNumber} de una de tus partidas${opening} jugaste <b>${esc(p.playedSan)}</b>. Ya encontraste la jugada más fuerte en cuatro repasos seguidos, cada vez más espaciados, así que está dominada.`;
    }),
  ] as VariantPool,
  closer: [
    v('cm1', () => 'Vuelve cada ocho semanas para que no pierda filo. El resto de tu cola sube por la misma escalera.'),
    v('cm2', (d) => (rarity(d) != null ? `${The(rarity(d)!)} de los jugadores de PatternChess ya dominó una posición.` : null)),
    v('cm3', () => 'Ya va una. Cada posición de tu cola puede llegar aquí de la misma forma.'),
  ] as VariantPool,
};

const pathRung = {
  subject: [
    v('sr1', (d) => `${P(count(d, 10))} ${one(count(d, 10), 'entrenado', 'entrenados')}`),
    v('sr2', (d) => `Un nuevo peldaño en tu camino: ${count(d, 10)} errores graves`),
    v('sr3', (d) => `Ya van ${count(d, 10)} errores graves entrenados`),
  ] as VariantPool,
  preheader: [
    v('pr1', (d) => (m(d)?.nextAt ? `Siguiente peldaño: ${m(d)!.nextAt} errores graves.` : 'Tu camino tiene un nuevo peldaño.')),
    v('pr2', () => 'Cada uno salió de tus propias partidas.'),
  ] as VariantPool,
  opener: [
    v('or1', (d) => `Entrenaste <b>${P(count(d, 10))}</b> de tus propias partidas. Es un nuevo peldaño en tu camino.`),
    v('or2', (d) =>
      `${count(d, 10)} errores graves, cada uno de una partida que jugaste de verdad, y cada uno repasado hasta que la respuesta fue tuya. Es un nuevo peldaño en tu camino.`,
    ),
    v('or3', (d) => {
      const x = m(d);
      if (!x?.count || !x.nextAt) return null;
      return `<b>${x.count}</b> errores graves entrenados, un nuevo peldaño en tu camino. El siguiente está en ${x.nextAt}, a ${P(x.nextAt - x.count)}.`;
    }),
  ] as VariantPool,
  closer: [
    v('cr1', () => 'Mira lo que desbloqueaste en tu camino.'),
    v('cr2', () => 'Cada error grave que entrenas en tu plan diario mueve el camino, así que sigue subiendo mientras sigas apareciendo.'),
  ] as VariantPool,
};

const streak = {
  subject: [
    v('sk1', (d) => `${count(d, 7)} días seguidos`),
    v('sk2', (d) => `Una racha de ${count(d, 7)} días`),
    v('sk3', (d) => (count(d, 7) >= 30 ? `${count(d, 7)} días seguidos entrenando` : null)),
  ] as VariantPool,
  preheader: [
    v('pk1', (d) => `${count(d, 7)} días de entrenamiento, uno tras otro.`),
    v('pk2', (d) => (m(d)?.nextAt ? `Próxima meta: ${m(d)!.nextAt} días.` : null)),
    v('pk3', () => 'Cada uno de esos días contó.'),
  ] as VariantPool,
  opener: [
    v('ok1', (d) => `Entrenaste <b>${count(d, 7)} días seguidos</b>. ${streakLine(count(d, 7))}`),
    v('ok2', (d) => {
      const longest = d.streakFacts?.longest;
      if (!longest || longest > count(d, 7)) return null;
      return `<b>${count(d, 7)} días seguidos</b>, tu racha más larga hasta ahora. ${streakLine(count(d, 7))}`;
    }),
  ] as VariantPool,
  closer: [
    v('ck1', (d) => (m(d)?.nextAt ? `Próxima meta: ${m(d)!.nextAt} días.` : 'Sigue así.')),
    v('ck2', (d) => (rarity(d) != null ? `${The(rarity(d)!)} de los jugadores de PatternChess ha llegado hasta aquí.` : null)),
    v('ck3', (d) =>
      d.streakFreezes > 0
        ? `Tienes ${countOf(d.streakFreezes, ['protector de racha guardado', 'protectores de racha guardados'], 'es')} para el día en que la vida se cruce en el camino.`
        : null,
    ),
  ] as VariantPool,
};

const rareAchievement = {
  subject: [
    v('sa1', (d) => `Logro desbloqueado: ${m(d)?.title ?? m(d)?.label ?? 'uno raro'}`),
    v('sa2', (d) => (m(d)?.title && rarity(d) != null ? `${m(d)!.title}: ${only(rarity(d)!)} de los jugadores lo tiene` : null)),
    v('sa3', (d) => (m(d)?.title ? `Conseguiste ${m(d)!.title}` : null)),
  ] as VariantPool,
  preheader: [
    v('pa1', (d) => `${m(d)?.title ?? m(d)?.label ?? 'Un logro raro'} ya está en tu perfil.`),
    v('pa2', (d) => (rarity(d) != null ? `${Only(rarity(d)!)} de los jugadores de PatternChess lo tiene.` : null)),
  ] as VariantPool,
  opener: [
    v('oa1', (d) => {
      const x = m(d);
      const title = esc(x?.title ?? x?.label ?? 'un logro raro');
      const what = x?.description ? ` (${esc(x.description.replace(/\.$/, ''))})` : '';
      return `Desbloqueaste <b>${title}</b>${what}.`;
    }),
    v('oa2', (d) => {
      const x = m(d);
      if (!x?.title || rarity(d) == null) return null;
      return `Desbloqueaste <b>${esc(x.title)}</b>. ${Only(rarity(d)!)} de los jugadores que entrenan en PatternChess lo tiene.`;
    }),
  ] as VariantPool,
  closer: [
    v('ca1', (d) => {
      const r = rarity(d);
      if (r == null) return 'Pocos jugadores tienen este.';
      return r < 1 ? 'Menos de 1 de cada 100 jugadores lo tiene.' : `Eso te coloca en el ${pct(r)} de jugadores que lo tiene.`;
    }),
    v('ca2', () => 'La lista completa, con cuántos jugadores tienen cada uno, está en tu página de logros.'),
  ] as VariantPool,
};

const generic = {
  subject: [v('sg1', () => 'Un nuevo hito')] as VariantPool,
  preheader: [v('pg1', () => 'Tu entrenamiento está dando frutos.')] as VariantPool,
  opener: [v('og1', () => 'Acabas de alcanzar un nuevo hito. Tu entrenamiento está dando frutos.')] as VariantPool,
  closer: [v('cg1', () => 'Sigue así.')] as VariantPool,
};

export const milestoneEs: MilestoneCopy = {
  sets: { 'first-mastered': firstMastered, 'path-rung': pathRung, streak, 'rare-achievement': rareAchievement, generic },
  label: 'Hito',
  cta: {
    'first-mastered': 'Ver tus posiciones dominadas',
    'path-rung': 'Ver tu camino',
    streak: 'Seguir así',
    'rare-achievement': 'Ver tus logros',
    generic: 'Ver tu progreso',
  },
  boardCaption: (p) => `Jugada ${p.moveNumber}${p.openingName ? ` · ${p.openingName}` : ''} · dominada`,
  boardAlt: 'Tu primera posición dominada',
  name: {
    'first-mastered': () => 'Primera posición dominada',
    'path-rung': (n) => `${n} errores graves entrenados`,
    streak: (n) => `Racha de ${n} días`,
    'rare-achievement': (title) => title,
  },
  detail: {
    'first-mastered': () => 'Resuelta al primer intento en cuatro repasos seguidos.',
    'path-rung': (_n, next) => (next ? `Un nuevo peldaño en tu camino. Siguiente: ${next}.` : 'El peldaño más alto de tu camino.'),
    streak: (n) => `${n} días seguidos de entrenamiento.`,
    'rare-achievement': (description) => description,
  },
};
