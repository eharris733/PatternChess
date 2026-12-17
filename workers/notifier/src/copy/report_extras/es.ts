// Features 3 + 6 copy, Spanish (neutral Latin American, tú): the weekly
// report's note label and its week-over-week section. Strings returned by
// functions are HTML unless marked text; numbers come in formatted. The
// motif label arrives in English (MOTIF_LABEL) and is translated here.
import { motifLabel } from '../motifs';
import type { ReportExtrasCopy } from './en';

export const reportExtrasEs: ReportExtrasCopy = {
  noteLabel: 'Notas sobre tu semana',

  deltaCaption: 'Cambio frente a la semana anterior',
  rows: {
    days: 'Días entrenados',
    solved: 'Errores graves resueltos',
    mastered: 'Nuevas dominadas',
    games: 'Partidas jugadas',
    minutes: 'Tiempo entrenando',
    rating: 'Cambio de rating',
    rank: 'Clasificación semanal',
  },
  daysValue: (n) => `${n} de 7`,
  solvedValue: (solved, attempted) => `${solved} de ${attempted}`,
  minutesValue: (n) => `${n} min`,

  personalBest: {
    'most-solved-week': 'la mayor cantidad de errores graves que has resuelto en una semana',
    'most-active-days': 'la mayor cantidad de días que has entrenado en una semana',
    'most-minutes-week': 'el mayor tiempo que has entrenado en una semana',
  },
  personalBests: (items) =>
    items.length === 1
      ? `<b>Nuevo récord personal:</b> ${items[0]}.`
      : `<b>Nuevos récords personales:</b> ${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}.`,

  rungs: (climbed, pathLink, toNext, nextAt) =>
    `Esta semana subiste ${climbed === 1 ? 'un peldaño' : `${climbed} peldaños`} en ${pathLink('tu camino')}.` +
    (toNext && nextAt ? ` El siguiente se abre en ${nextAt} errores graves; te faltan ${toNext}.` : ' Era el peldaño más alto.'),

  motif: (label, solved, attempted) =>
    `Patrón más entrenado: <b>${motifLabel(label, 'es')}</b>, ${solved} de ${attempted} resueltos al primer intento.`,

  toughestCaption: (misses) =>
    `Tu posición más difícil de la semana: la has fallado ${misses} ${misses === '1' ? 'vez' : 'veces'} hasta ahora. Dale una vuelta más.`,
  toughestAlt: 'La posición que más fallaste esta semana',
  toughestLink: 'Inténtalo de nuevo',
};
