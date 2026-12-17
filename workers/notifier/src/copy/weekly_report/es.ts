// weekly_report copy, Spanish (neutral Latin American, tú). A translation of
// en.ts: same slots and variant ids (the stats key), same data conditions.
// The top motif arrives as the English label (MOTIF_LABEL) and is printed
// in the app's Spanish (copy/motifs). "Elo" stays.

import { v, type VariantPool } from '../variants';
import { countOf, esc, num } from '../../templates/format';
import { fit, lowerFirst } from '../snippets';
import { motifLabel } from '../motifs';
import type { EmailData, WeeklyReport } from '../../templates/types';
import { EMPTY_REPORT, type WeeklyReportCopy } from './en';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');
/** Mastery counts every kind (openings and endgames too), so it stays "posiciones". */
const M = (n: number) => countOf(n, ['posición', 'posiciones'], 'es');
const D = (n: number) => countOf(n, ['día', 'días'], 'es');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);
/** "52 errores graves resueltos" */
const solvedP = (n: number) => `${P(n)} ${one(n, 'resuelto', 'resueltos')}`;

const rep = (d: EmailData): WeeklyReport => d.report ?? EMPTY_REPORT;
const motif = (d: EmailData) => (rep(d).topMotif ? motifLabel(rep(d).topMotif!, 'es') : null);

function originalHeadline(d: EmailData): string {
  const r = rep(d);
  return r.activeDays >= 5
    ? `${r.activeDays} días de 7. Así se ve la constancia.`
    : r.activeDays > 0
      ? `${D(r.activeDays)} de entrenamiento esta semana. La próxima, apunta a uno más.`
      : 'Una semana tranquila. Con una sesión basta para retomar.';
}

const subject: VariantPool = [
  v('s1', (d) => `Tu semana: ${solvedP(rep(d).solved)}, racha de ${d.streak} días`),
  v('s2', (d) => {
    const prev = d.reportDelta?.previous;
    const r = rep(d);
    return prev && r.solved > prev.solved && prev.solved > 0 ? `${r.solved} errores graves resueltos esta semana, frente a ${prev.solved} la anterior` : null;
  }),
  v('s3', (d) => (rep(d).activeDays > 0 ? `${rep(d).activeDays} de 7 días con entrenamiento esta semana` : null)),
  v('s4', (d) =>
    rep(d).newlyMastered > 0 ? `${M(rep(d).newlyMastered)} ${one(rep(d).newlyMastered, 'dominada', 'dominadas')} esta semana` : null,
  ),
  v('s5', (d) => {
    const r = rep(d);
    return r.eloChange != null && r.eloChange > 0 ? `Tu semana: +${r.eloChange} de rating, ${solvedP(r.solved)}` : null;
  }),
  v('s6', (d) => {
    const m = motif(d);
    return m ? fit(`El error más común de tu semana: ${lowerFirst(m)}`, SUBJECT_MAX) : null;
  }),
  v('s7', (d) =>
    d.reportDelta?.personalBests.includes('most-solved-week') && rep(d).solved > 0
      ? `Tu mejor semana hasta ahora: ${solvedP(rep(d).solved)}`
      : null,
  ),
  v('s8', (d) => (rep(d).activeDays === 0 ? 'Una semana tranquila. Tus errores graves conservaron su lugar' : null)),
];

const preheader: VariantPool = [
  v('p1', (d) => originalHeadline(d)),
  v('p2', (d) => {
    const r = rep(d);
    return r.minutes > 0 && r.activeDays > 0
      ? `${countOf(r.minutes, ['minuto', 'minutos'], 'es')} en ${D(r.activeDays)}. Esto es lo que salió de ahí.`
      : null;
  }),
  v('p3', (d) => {
    const r = rep(d);
    return r.attempted > 0 ? fit(`${r.solved} de ${r.attempted} errores graves resueltos esta semana. Aquí va el resto.`, PREHEADER_MAX) : null;
  }),
  v('p4', (d) =>
    rep(d).gamesPlayed > 0
      ? `${countOf(rep(d).gamesPlayed, ['partida jugada', 'partidas jugadas'], 'es')} esta semana. Así fue el entrenamiento.`
      : null,
  ),
  v('p5', () => 'Tu semana en números, y una cosa que buscar en tu próxima partida.'),
];

const headline: VariantPool = [
  v('h1', (d) => originalHeadline(d)),
  v('h2', (d) =>
    rep(d).activeDays >= 5 ? `Entrenaste ${rep(d).activeDays} días esta semana. Poco y seguido es como se fijan los patrones.` : null,
  ),
  v('h3', (d) => {
    const r = rep(d);
    const prev = d.reportDelta?.previous;
    if (!prev || r.activeDays <= 0 || r.activeDays >= 5) return null;
    if (r.activeDays > prev.activeDays)
      return `${D(r.activeDays)} de entrenamiento esta semana, frente a ${prev.activeDays} la anterior. Vas en la buena dirección.`;
    if (r.activeDays < prev.activeDays)
      return `${D(r.activeDays)} de entrenamiento esta semana, después de ${prev.activeDays} la anterior. La próxima, intenta igualarla.`;
    return `${D(r.activeDays)} de entrenamiento, igual que la semana pasada. Constante. Un día más la próxima semana lo sube.`;
  }),
  v('h4', (d) =>
    rep(d).activeDays === 0
      ? 'Esta semana no hubo entrenamiento. Tus errores graves conservaron su lugar en la cola, y una sesión lo retoma enseguida.'
      : null,
  ),
  v('h5', (d) => {
    const r = rep(d);
    const prev = d.reportDelta?.previous;
    const diff = prev ? r.solved - prev.solved : 0;
    return prev && diff > 0 ? `<b>${solvedP(r.solved)}</b> esta semana, ${diff} más que la anterior.` : null;
  }),
  v('h6', (d) =>
    d.streak >= 7 && rep(d).activeDays > 0
      ? `Empiezas la próxima semana con una <b>racha de ${d.streak} días</b>. Una sesión mañana la mantiene.`
      : null,
  ),
];

const motifSlot: VariantPool = [
  v('m1', (d) =>
    motif(d) ? `Tu error grave más común esta semana: <b>${esc(motif(d)!)}</b>. Búscalo en tu próxima partida.` : '',
  ),
  v('m2', (d) =>
    motif(d)
      ? `<b>${esc(motif(d)!)}</b> apareció más que cualquier otra cosa esta semana. Antes de cada jugada de tu próxima partida, revisa si está ahí.`
      : null,
  ),
  v('m3', (d) =>
    motif(d)
      ? `Un patrón encabezó los errores graves nuevos de esta semana: <b>${esc(motif(d)!)}</b>. Tu cola te los seguirá trayendo hasta que los veas tú primero.`
      : null,
  ),
];

const community: VariantPool = [
  v('k1', (d) => `En todo PatternChess, los jugadores ya ganaron <b>${num(d.communityElo, 'es')} puntos de Elo</b>. Sigue sumando.`),
  v('k2', (d) => `Entre todos, los jugadores de PatternChess han ganado <b>${num(d.communityElo, 'es')} puntos de Elo</b> hasta ahora.`),
  v('k3', (d) => `El total de todos los jugadores de PatternChess: <b>${num(d.communityElo, 'es')} puntos de Elo</b> ganados hasta ahora.`),
];

const closer: VariantPool = [
  v('c1', () => 'Nos vemos el próximo domingo.'),
  v('c2', () => 'Mañana es lunes. Una sesión corta marca el ritmo de la semana.'),
  v('c3', (d) => {
    const s = d.streakFacts;
    return s && d.streak > 0 && s.longest > d.streak
      ? `Tu racha más larga es de ${s.longest} días. ${countOf(s.longest - d.streak, ['día más', 'días más'], 'es')} y la igualas.`
      : null;
  }),
  v('c4', (d) => {
    const at = d.streakFacts?.nextFreezeAt;
    return at != null && d.streak > 0 && at > d.streak
      ? `${countOf(at - d.streak, ['día más', 'días más'], 'es')} y ganas otro protector de racha.`
      : null;
  }),
  v('c5', (d) =>
    rep(d).gamesPlayed > 0 ? '¿Jugaste esta semana alguna partida que te haya gustado especialmente? Responde y cuéntamela.' : null,
  ),
];

export const weeklyReportEs: WeeklyReportCopy = {
  slots: { subject, preheader, headline, motif: motifSlot, community, closer },
  label: 'Tu semana de ajedrez',
  cta: 'Ver tu panel',
  stats: {
    daysTrained: 'Días entrenados',
    daysValue: (n) => `${n} de 7`,
    solved: 'Errores graves resueltos',
    solvedValue: (solved, attempted) => `${solved} de ${attempted}`,
    mastered: 'Nuevas dominadas',
    games: 'Partidas jugadas',
    time: 'Tiempo entrenando',
    minutesValue: (n) => `${n} min`,
    rating: 'Cambio de rating',
    leaderboard: 'Clasificación semanal',
  },
};
