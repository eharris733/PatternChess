// weekly_report copy, Brazilian Portuguese (você). A translation of en.ts:
// same slots and variant ids (the stats key), same data conditions. The top
// motif arrives as the English label (MOTIF_LABEL) and is printed in the
// app's Portuguese (copy/motifs). "Elo" stays.

import { v, type VariantPool } from '../variants';
import { countOf, esc, num } from '../../templates/format';
import { fit, lowerFirst } from '../snippets';
import { motifLabel } from '../motifs';
import type { EmailData, WeeklyReport } from '../../templates/types';
import { EMPTY_REPORT, type WeeklyReportCopy } from './en';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');
/** Mastery counts keep "posição": they include openings and endgames. */
const PM = (n: number) => countOf(n, ['posição', 'posições'], 'pt');
const D = (n: number) => countOf(n, ['dia', 'dias'], 'pt');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);
/** "52 erros graves resolvidos" */
const solvedP = (n: number) => `${P(n)} ${one(n, 'resolvido', 'resolvidos')}`;

const rep = (d: EmailData): WeeklyReport => d.report ?? EMPTY_REPORT;
const motif = (d: EmailData) => (rep(d).topMotif ? motifLabel(rep(d).topMotif!, 'pt') : null);

function originalHeadline(d: EmailData): string {
  const r = rep(d);
  return r.activeDays >= 5
    ? `${r.activeDays} dias de 7. Isso é constância.`
    : r.activeDays > 0
      ? `${D(r.activeDays)} de treino esta semana. Na próxima, tente um a mais.`
      : 'Uma semana tranquila. Uma sessão basta para retomar.';
}

const subject: VariantPool = [
  v('s1', (d) => `Sua semana: ${solvedP(rep(d).solved)}, sequência de ${d.streak} dias`),
  v('s2', (d) => {
    const prev = d.reportDelta?.previous;
    const r = rep(d);
    if (!prev || r.solved <= prev.solved || prev.solved <= 0) return null;
    return (
      fit(`${solvedP(r.solved)} esta semana, contra ${prev.solved} na anterior`, SUBJECT_MAX) ??
      `${r.solved} resolvidos esta semana, contra ${prev.solved} na anterior`
    );
  }),
  v('s3', (d) => (rep(d).activeDays > 0 ? `${rep(d).activeDays} de 7 dias com treino esta semana` : null)),
  v('s4', (d) =>
    rep(d).newlyMastered > 0 ? `${PM(rep(d).newlyMastered)} ${one(rep(d).newlyMastered, 'dominada', 'dominadas')} esta semana` : null,
  ),
  v('s5', (d) => {
    const r = rep(d);
    return r.eloChange != null && r.eloChange > 0 ? `Sua semana: +${r.eloChange} de rating, ${solvedP(r.solved)}` : null;
  }),
  v('s6', (d) => {
    const m = motif(d);
    return m ? fit(`O deslize mais comum da sua semana: ${lowerFirst(m)}`, SUBJECT_MAX) : null;
  }),
  v('s7', (d) =>
    d.reportDelta?.personalBests.includes('most-solved-week') && rep(d).solved > 0
      ? `Sua melhor semana até agora: ${solvedP(rep(d).solved)}`
      : null,
  ),
  v('s8', (d) => (rep(d).activeDays === 0 ? 'Uma semana tranquila. Seus erros graves mantiveram o lugar' : null)),
];

const preheader: VariantPool = [
  v('p1', (d) => originalHeadline(d)),
  v('p2', (d) => {
    const r = rep(d);
    return r.minutes > 0 && r.activeDays > 0
      ? `${countOf(r.minutes, ['minuto', 'minutos'], 'pt')} em ${D(r.activeDays)}. Veja o que saiu disso.`
      : null;
  }),
  v('p3', (d) => {
    const r = rep(d);
    return r.attempted > 0 ? fit(`${r.solved} de ${r.attempted} erros graves resolvidos esta semana. Veja o resto.`, PREHEADER_MAX) : null;
  }),
  v('p4', (d) =>
    rep(d).gamesPlayed > 0
      ? `${countOf(rep(d).gamesPlayed, ['partida jogada', 'partidas jogadas'], 'pt')} esta semana. Veja como foi o treino.`
      : null,
  ),
  v('p5', () => 'Sua semana em números, e uma coisa para observar na sua próxima partida.'),
];

const headline: VariantPool = [
  v('h1', (d) => originalHeadline(d)),
  v('h2', (d) =>
    rep(d).activeDays >= 5 ? `Você treinou em ${rep(d).activeDays} dias esta semana. Pouco e sempre é como os padrões fixam.` : null,
  ),
  v('h3', (d) => {
    const r = rep(d);
    const prev = d.reportDelta?.previous;
    if (!prev || r.activeDays <= 0 || r.activeDays >= 5) return null;
    if (r.activeDays > prev.activeDays)
      return `${D(r.activeDays)} de treino esta semana, contra ${prev.activeDays} na anterior. No caminho certo.`;
    if (r.activeDays < prev.activeDays)
      return `${D(r.activeDays)} de treino esta semana, depois de ${prev.activeDays} na semana anterior. Na próxima, tente igualar.`;
    return `${D(r.activeDays)} de treino, igual à semana passada. Constante. Um dia a mais na próxima semana já sobe esse número.`;
  }),
  v('h4', (d) =>
    rep(d).activeDays === 0
      ? 'Nenhum treino registrado esta semana. Seus erros graves mantiveram o lugar na fila, e uma sessão retoma tudo na hora.'
      : null,
  ),
  v('h5', (d) => {
    const r = rep(d);
    const prev = d.reportDelta?.previous;
    const diff = prev ? r.solved - prev.solved : 0;
    return prev && diff > 0 ? `<b>${solvedP(r.solved)}</b> esta semana, ${diff} a mais que na semana passada.` : null;
  }),
  v('h6', (d) =>
    d.streak >= 7 && rep(d).activeDays > 0
      ? `Você começa a próxima semana com uma <b>sequência de ${d.streak} dias</b>. Uma sessão amanhã mantém a sequência.`
      : null,
  ),
];

const motifSlot: VariantPool = [
  v('m1', (d) =>
    motif(d) ? `Seu erro grave mais comum esta semana: <b>${esc(motif(d)!)}</b>. Fique de olho nele na sua próxima partida.` : '',
  ),
  v('m2', (d) =>
    motif(d)
      ? `<b>${esc(motif(d)!)}</b> apareceu mais do que qualquer outra coisa esta semana. Antes de cada lance da sua próxima partida, confira se ele está lá.`
      : null,
  ),
  v('m3', (d) =>
    motif(d)
      ? `Um padrão liderou os novos erros graves da semana: <b>${esc(motif(d)!)}</b>. Sua fila vai continuar trazendo esses erros de volta até você enxergá-lo primeiro.`
      : null,
  ),
];

const community: VariantPool = [
  v('k1', (d) => `No PatternChess, os jogadores já ganharam <b>${num(d.communityElo, 'pt')} pontos de Elo</b> no total. Continue somando.`),
  v('k2', (d) => `Somados, os jogadores do PatternChess já ganharam <b>${num(d.communityElo, 'pt')} pontos de Elo</b> até agora.`),
  v('k3', (d) => `O total de todos os jogadores do PatternChess até agora: <b>${num(d.communityElo, 'pt')} pontos de Elo</b> ganhos.`),
];

const closer: VariantPool = [
  v('c1', () => 'Até o próximo domingo.'),
  v('c2', () => 'Amanhã é segunda-feira. Uma sessão curta dá o ritmo da semana.'),
  v('c3', (d) => {
    const s = d.streakFacts;
    return s && d.streak > 0 && s.longest > d.streak
      ? `Sua maior sequência é de ${s.longest} dias. Mais ${D(s.longest - d.streak)} e você a iguala.`
      : null;
  }),
  v('c4', (d) => {
    const at = d.streakFacts?.nextFreezeAt;
    return at != null && d.streak > 0 && at > d.streak ? `Mais ${D(at - d.streak)} e você ganha outro protetor de sequência.` : null;
  }),
  v('c5', (d) =>
    rep(d).gamesPlayed > 0 ? 'Jogou alguma partida esta semana de que gostou muito? Responda e me conte.' : null,
  ),
];

export const weeklyReportPt: WeeklyReportCopy = {
  slots: { subject, preheader, headline, motif: motifSlot, community, closer },
  label: 'Sua semana no xadrez',
  cta: 'Ver seu painel',
  stats: {
    daysTrained: 'Dias de treino',
    daysValue: (n) => `${n} de 7`,
    solved: 'Erros graves resolvidos',
    solvedValue: (solved, attempted) => `${solved} de ${attempted}`,
    mastered: 'Novas dominadas',
    games: 'Partidas jogadas',
    time: 'Tempo de treino',
    minutesValue: (n) => `${n} min`,
    rating: 'Variação de rating',
    leaderboard: 'Classificação semanal',
  },
};
