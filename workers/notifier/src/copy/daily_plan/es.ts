// daily_plan copy, Spanish (neutral Latin American, tú). A translation of
// en.ts: same slots and variant ids (the stats key), same data conditions.
// Terms follow the app's es catalog: "errores graves", "racha",
// "partidas". Opening names and SAN stay as they are; "Elo" stays.

import { v, type VariantPool } from '../variants';
import { countOf, esc, planLine } from '../../templates/format';
import { daySubject } from '../../templates/sections/day';
import { fit, shortDate, todaysCount } from '../snippets';
import type { EmailData } from '../../templates/types';
import type { DailyPlanCopy } from './en';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

const DAY_MONTH = new Intl.DateTimeFormat('es', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** 'YYYY-MM-DD' → '28 de noviembre' (null when en's shortDate is). */
function longDay(iso: string | null | undefined): string | null {
  if (!iso || !shortDate(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAY_MONTH.format(new Date(Date.UTC(y, m - 1, d)));
}

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');

/** "en blitz" / "en rápidas"; unknown categories as they come. */
const TC: Record<string, string> = {
  bullet: 'en bullet',
  blitz: 'en blitz',
  rapid: 'en rápidas',
  classical: 'en clásicas',
  daily: 'por correspondencia',
  correspondence: 'por correspondencia',
};

function ratingGain(d: EmailData): { gain: number; tc: string } | null {
  const r = d.recent;
  if (!r || r.ratingNow == null || r.ratingWeekAgo == null || !r.timeControl) return null;
  const gain = r.ratingNow - r.ratingWeekAgo;
  return gain > 0 ? { gain, tc: TC[r.timeControl] ?? `en ${r.timeControl}` } : null;
}

/** "3 repasos de apertura y 2 finales" from the full plan, or null. */
function extraSteps(d: EmailData): string | null {
  const p = d.plan;
  if (!p) return null;
  const parts: string[] = [];
  if (p.openings.goal > 0) parts.push(countOf(p.openings.goal, ['repaso de apertura', 'repasos de apertura'], 'es'));
  if (p.endgames.goal > 0) parts.push(countOf(p.endgames.goal, ['final', 'finales'], 'es'));
  return parts.length ? parts.join(' y ') : null;
}

const subject: VariantPool = [
  v('s1', (d) => fit(`Plan de hoy: ${planLine(d)}`, SUBJECT_MAX) ?? `Plan de hoy: ${planLine({ ...d, plan: undefined })}`),
  v('s2', (d) => (d.dueNow > 0 ? `${P(d.dueNow)} de tus partidas para corregir hoy` : null)),
  v('s3', (d) => (d.featured ? fit(`Jugaste ${d.featured.playedSan} aquí. ¿Qué era mejor?`, SUBJECT_MAX) : null)),
  v('s4', (d) => {
    const g = ratingGain(d);
    return g ? fit(`Subiste ${g.gain} ${g.tc} esta semana. Hoy te esperan tus errores graves`, SUBJECT_MAX) : null;
  }),
  v('s5', (d) =>
    d.recent && d.recent.blundersYesterday >= 2 ? `Las partidas de ayer dejaron ${P(d.recent.blundersYesterday)} para corregir` : null,
  ),
  v('s6', (d) => (d.streak >= 3 && d.dueNow > 0 ? `Día ${d.streak + 1} de tu racha: ${P(d.dueNow)} para hoy` : null)),
  v('s7', (d) => daySubject(d, todaysCount(d.positionsGoal, d.dueNow))),
  v('s8', (d) => {
    const l = d.plan?.lesson;
    return l ? fit(`${l.courseTitle}, día ${l.day}, ya está disponible`, SUBJECT_MAX) : null;
  }),
];

const preheader: VariantPool = [
  v('p1', (d) => `${P(d.dueNow)} para hoy. Unos diez minutos.`),
  v('p2', (d) => `Corrige ${P(d.positionsGoal)} y el día está hecho.`),
  v('p3', (d) => {
    const f = d.featured;
    if (!f) return null;
    const date = longDay(f.gameDate);
    return fit(
      `Jugada ${f.moveNumber}${f.timeControl ? ` de tu partida de ${f.timeControl}` : ''}${date ? ` del ${date}` : ''}. Encuentra lo que se te pasó.`,
      PREHEADER_MAX,
    );
  }),
  v('p4', (d) => (d.dueNow > 0 ? `${P(d.dueNow)} para hoy, de partidas que jugaste tú.` : null)),
  v('p5', (d) => (d.streak >= 2 ? `Racha de ${d.streak} días. La sesión de hoy la mantiene.` : null)),
  v('p6', (d) => {
    const extra = extraSteps(d);
    return extra ? fit(`Primero los errores graves, luego ${extra}.`, PREHEADER_MAX) : null;
  }),
];

const opener: VariantPool = [
  v('o1', (d) =>
    d.freshBlunders > 1
      ? `Tus últimas partidas sumaron <b>${countOf(d.freshBlunders, ['error grave nuevo', 'errores graves nuevos'], 'es')}</b>. Cada uno es un patrón que puedes corregir antes de que te vuelva a costar.`
      : d.freshBlunders === 1
        ? 'Tus últimas partidas sumaron un error grave nuevo. Es poco, pero cuenta.'
        : 'No hay partidas nuevas desde ayer. Una o dos partidas hoy le dan a mañana material nuevo.',
  ),
  v('o2', (d) =>
    d.dueNow > 0
      ? `<b>${P(d.dueNow)}</b> de tus propias partidas ${d.dueNow === 1 ? 'vuelve' : 'vuelven'} hoy. Resuelve uno y volverá más adelante, cada vez más espaciado, hasta que la jugada te salga sola.`
      : null,
  ),
  v('o3', (d) =>
    d.featured
      ? `En una de tus partidas jugaste <b>${esc(d.featured.playedSan)}</b> en la jugada ${d.featured.moveNumber}. Había algo mejor, y está en tu cola de hoy.`
      : null,
  ),
  v('o4', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `Hoy algo rápido: corrige <b>${P(n)}</b> y terminas tu entrenamiento del día.` : null;
  }),
  v('o5', (d) => {
    const r = d.recent;
    if (!r || r.gamesYesterday <= 0 || r.blundersYesterday !== 0) return null;
    return r.gamesYesterday === 1
      ? 'Ayer jugaste una partida y no sumó ningún error grave nuevo a tu cola. Así debe ser.'
      : `Ayer jugaste <b>${countOf(r.gamesYesterday, ['partida', 'partidas'], 'es')}</b> y ninguna sumó un error grave nuevo a tu cola. Así debe ser.`;
  }),
  v('o6', (d) =>
    d.featured?.openingName
      ? `La cola de hoy incluye un error grave de una de tus partidas de <b>${esc(d.featured.openingName)}</b>.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Deja de posponer tu mejora. Diez minutos hoy valen más que dos horas el próximo domingo.'),
  v('c2', () => 'Poco y a diario es como se fijan los patrones. Diez minutos bastan.'),
  v('c3', (d) => (d.streak >= 2 ? `Llevas una racha de ${d.streak} días. Hoy la mantienes.` : null)),
  v('c4', () => 'Antes de cada jugada hoy: jaques, capturas, amenazas. Luego decide.'),
  v('c5', (d) =>
    d.gamesGoal > 0
      ? `Después juega ${d.gamesGoal === 1 ? 'tu partida' : `tus ${d.gamesGoal} partidas`}. Lo que se te escape ahí llega aquí como un error grave para corregir.`
      : null,
  ),
  v('c6', () => 'La repetición espaciada solo funciona si apareces. Hoy cuenta.'),
];

export const dailyPlanEs: DailyPlanCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Plan de hoy',
  cta: 'Empezar el plan de hoy',
  stats: { toTrain: 'Errores graves para corregir', due: 'Pendientes en tu cola', games: 'Partidas para jugar' },
};
