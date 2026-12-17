// ready copy, Spanish (neutral Latin American, tú). A translation of en.ts:
// same slots and variant ids (the stats key), same data conditions.

import { v, type VariantPool } from '../variants';
import { countOf, esc } from '../../templates/format';
import { fit, shortDate, todaysCount } from '../snippets';
import type { EmailData } from '../../templates/types';
import type { ReadyCopy } from './en';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

const DAY_MONTH = new Intl.DateTimeFormat('es', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** 'YYYY-MM-DD' → '28 de noviembre'; null exactly when en's shortDate is. */
function date(iso: string | null | undefined): string | null {
  if (!iso || !shortDate(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAY_MONTH.format(new Date(Date.UTC(y, m - 1, d)));
}

const first = (d: EmailData) => todaysCount(d.positionsGoal, d.dueNow);

const subject: VariantPool = [
  v('s1', (d) => `${countOf(d.dueNow, ['error grave', 'errores graves'], 'es')} de tus partidas, ${one(d.dueNow, 'listo', 'listos')} para entrenar`),
  v('s2', (d) =>
    d.featured ? fit(`Jugada ${d.featured.moveNumber}: jugaste ${d.featured.playedSan}. Había algo mejor.`, SUBJECT_MAX) : null,
  ),
  v('s3', (d) => {
    const n = first(d);
    if (n <= 0) return null;
    return n === 1 ? 'Tu primer error grave está listo' : `Tus primeros ${P(n)} están listos`;
  }),
  v('s4', (d) =>
    d.featured?.openingName ? fit(`Te espera un error grave de tus partidas de ${d.featured.openingName}`, SUBJECT_MAX) : null,
  ),
  v('s5', (d) => (d.dueNow > 0 ? `Encontramos ${P(d.dueNow)} que ${one(d.dueNow, 'vale', 'valen')} la pena corregir` : null)),
  v('s6', () => 'Cinco minutos y tu primera sesión está hecha'),
];

const preheader: VariantPool = [
  v('p1', () => 'Tu primera sesión lleva unos cinco minutos.'),
  v('p2', (d) => (first(d) > 0 ? `Empieza con ${first(d)}. Cada uno vuelve cada vez más espaciado, hasta que se te queda.` : null)),
  v('p3', (d) => {
    const f = d.featured;
    const day = f ? date(f.gameDate) : null;
    if (!f || !f.timeControl || !day) return null;
    return fit(`De tu partida de ${f.timeControl} del ${day}. Encuentra la jugada que se te pasó.`, PREHEADER_MAX);
  }),
  v('p4', () => 'Todos vienen de partidas que jugaste tú.'),
  v('p5', () => 'Tus partidas ya están analizadas. Esto es lo que encontramos.'),
];

const opener: VariantPool = [
  v(
    'o1',
    (d) =>
      `Revisamos tus partidas y encontramos <b>${P(d.dueNow)}</b>, ${one(d.dueNow, 'una jugada que cambió', 'jugadas que cambiaron')} la partida. Cada uno vuelve el día 1, 3, 7 y 21, hasta que la jugada correcta te sale sola.`,
  ),
  v(
    'o2',
    (d) =>
      `Tus partidas ya están analizadas: encontramos <b>${P(d.dueNow)}</b>, ${one(d.dueNow, 'una jugada', 'jugadas')} con una alternativa más fuerte, y ${one(d.dueNow, 'ya está', 'ya están')} en tu cola de entrenamiento.`,
  ),
  v('o3', (d) => {
    const f = d.featured;
    if (!f) return null;
    const day = date(f.gameDate);
    const game = f.timeControl ? `tu partida de ${esc(f.timeControl)}` : 'una de tus partidas';
    return `Aquí tienes uno para empezar, de ${game}${day ? ` del ${day}` : ''}, jugada ${f.moveNumber}. Jugaste <b>${esc(f.playedSan)}</b>. Échale otro vistazo.`;
  }),
  v(
    'o4',
    (d) =>
      `Cada error grave de tu cola es un momento de tus propias partidas en el que había una jugada mejor. Por ahora hay <b>${P(d.dueNow)}</b>, y llegan más cada vez que juegas.`,
  ),
  v(
    'o5',
    (d) =>
      `<b>${P(d.dueNow)}</b> de tus partidas ${one(d.dueNow, 'está listo', 'están listos')}. Resuelve uno al primer intento y vuelve a los 3 días, luego a los 7 y luego a los 21. Si fallas, lo vuelves a ver mañana.`,
  ),
];

const closer: VariantPool = [
  v('c1', (d) => `Empieza con ${P(first(d))}. Con eso, hoy está hecho.`),
  v('c2', (d) => (first(d) > 0 ? `Hoy solo te pide corregir ${P(first(d))}.` : null)),
  v('c3', (d) => (first(d) > 0 ? `Corrige ${P(first(d))} hoy. La cola crece a partir de ahí.` : null)),
  v('c4', () => 'Tómate tu tiempo con cada uno. Jaques, capturas, amenazas, y luego juega.'),
];

export const readyEs: ReadyCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Tus errores graves están listos',
  cta: 'Resolver el primero',
};
