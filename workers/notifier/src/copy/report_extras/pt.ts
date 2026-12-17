// Features 3 + 6 copy, Brazilian Portuguese (você): the weekly report's note
// label and its week-over-week section. Strings returned by functions are
// HTML unless marked text; numbers come in formatted. The motif label arrives
// in English (MOTIF_LABEL) and is translated here.
import { motifLabel } from '../motifs';
import type { ReportExtrasCopy } from './en';

export const reportExtrasPt: ReportExtrasCopy = {
  noteLabel: 'Notas sobre a sua semana',

  deltaCaption: 'Variação em relação à semana anterior',
  rows: {
    days: 'Dias de treino',
    solved: 'Erros graves resolvidos',
    mastered: 'Novas dominadas',
    games: 'Partidas jogadas',
    minutes: 'Tempo de treino',
    rating: 'Variação de rating',
    rank: 'Classificação semanal',
  },
  daysValue: (n) => `${n} de 7`,
  solvedValue: (solved, attempted) => `${solved} de ${attempted}`,
  minutesValue: (n) => `${n} min`,

  personalBest: {
    'most-solved-week': 'o maior número de erros graves que você já corrigiu numa semana',
    'most-active-days': 'o maior número de dias que você já treinou numa semana',
    'most-minutes-week': 'o maior tempo que você já treinou numa semana',
  },
  personalBests: (items) =>
    items.length === 1
      ? `<b>Novo recorde pessoal:</b> ${items[0]}.`
      : `<b>Novos recordes pessoais:</b> ${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}.`,

  rungs: (climbed, pathLink, toNext, nextAt) =>
    `Esta semana você subiu ${climbed === 1 ? 'um degrau' : `${climbed} degraus`} na ${pathLink('sua trilha')}.` +
    (toNext && nextAt ? ` O próximo abre em ${nextAt} erros graves; faltam ${toNext}.` : ' Esse era o degrau mais alto.'),

  motif: (label, solved, attempted) =>
    `Padrão mais treinado: <b>${motifLabel(label, 'pt')}</b>, ${solved} de ${attempted} resolvidos de primeira.`,

  toughestCaption: (misses) =>
    `Sua posição mais difícil da semana: você já errou ${misses} ${misses === '1' ? 'vez' : 'vezes'}. Dê mais uma olhada.`,
  toughestAlt: 'A posição que você mais errou esta semana',
  toughestLink: 'Tentar de novo',
};
