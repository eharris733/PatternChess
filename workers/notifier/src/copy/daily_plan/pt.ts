// daily_plan copy, Brazilian Portuguese (você). A translation of en.ts: same
// slots and variant ids (the stats key), same data conditions. Terms follow
// the app's pt catalog: "erros graves" (the Train step is "Corrija N erros graves"), "sequência", "partidas".
// Opening names and SAN stay as they are; "Elo" stays.

import { v, type VariantPool } from '../variants';
import { countOf, esc, planLine } from '../../templates/format';
import { daySubject } from '../../templates/sections/day';
import { fit, shortDate, todaysCount } from '../snippets';
import type { EmailData } from '../../templates/types';
import type { DailyPlanCopy } from './en';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

const DAY_MONTH = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** 'YYYY-MM-DD' → '28 de novembro' (null when en's shortDate is). */
function longDay(iso: string | null | undefined): string | null {
  if (!iso || !shortDate(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAY_MONTH.format(new Date(Date.UTC(y, m - 1, d)));
}

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');

/** "no blitz" / "no rápido"; unknown categories as they come. */
const TC: Record<string, string> = {
  bullet: 'no bullet',
  blitz: 'no blitz',
  rapid: 'no rápido',
  classical: 'no clássico',
  daily: 'por correspondência',
  correspondence: 'por correspondência',
};

function ratingGain(d: EmailData): { gain: number; tc: string } | null {
  const r = d.recent;
  if (!r || r.ratingNow == null || r.ratingWeekAgo == null || !r.timeControl) return null;
  const gain = r.ratingNow - r.ratingWeekAgo;
  return gain > 0 ? { gain, tc: TC[r.timeControl] ?? `no ${r.timeControl}` } : null;
}

/** "3 revisões de abertura e 2 finais" from the full plan, or null. */
function extraSteps(d: EmailData): string | null {
  const p = d.plan;
  if (!p) return null;
  const parts: string[] = [];
  if (p.openings.goal > 0) parts.push(countOf(p.openings.goal, ['revisão de abertura', 'revisões de abertura'], 'pt'));
  if (p.endgames.goal > 0) parts.push(countOf(p.endgames.goal, ['final', 'finais'], 'pt'));
  return parts.length ? parts.join(' e ') : null;
}

const subject: VariantPool = [
  v('s1', (d) => fit(`Plano de hoje: ${planLine(d)}`, SUBJECT_MAX) ?? `Plano de hoje: ${planLine({ ...d, plan: undefined })}`),
  v('s2', (d) => (d.dueNow > 0 ? `${P(d.dueNow)} das suas partidas para corrigir hoje` : null)),
  v('s3', (d) => (d.featured ? fit(`Você jogou ${d.featured.playedSan} aqui. O que era melhor?`, SUBJECT_MAX) : null)),
  v('s4', (d) => {
    const g = ratingGain(d);
    return g ? fit(`Você subiu ${g.gain} ${g.tc} esta semana. Corrija os erros graves de hoje`, SUBJECT_MAX) : null;
  }),
  v('s5', (d) =>
    d.recent && d.recent.blundersYesterday >= 2 ? `As partidas de ontem deixaram ${P(d.recent.blundersYesterday)} para corrigir` : null,
  ),
  v('s6', (d) => (d.streak >= 3 && d.dueNow > 0 ? `Dia ${d.streak + 1} da sua sequência: ${P(d.dueNow)} para hoje` : null)),
  v('s7', (d) => daySubject(d, todaysCount(d.positionsGoal, d.dueNow))),
  v('s8', (d) => {
    const l = d.plan?.lesson;
    return l ? fit(`${l.courseTitle}, dia ${l.day}, já está disponível`, SUBJECT_MAX) : null;
  }),
];

const preheader: VariantPool = [
  v('p1', (d) => `${P(d.dueNow)} para hoje. Uns dez minutos.`),
  v('p2', (d) => `Corrija ${P(d.positionsGoal)} e o dia está feito.`),
  v('p3', (d) => {
    const f = d.featured;
    if (!f) return null;
    const date = longDay(f.gameDate);
    return fit(
      `Lance ${f.moveNumber}${f.timeControl ? ` da sua partida de ${f.timeControl}` : ''}${date ? ` em ${date}` : ''}. Encontre o que passou despercebido.`,
      PREHEADER_MAX,
    );
  }),
  v('p4', (d) => (d.dueNow > 0 ? `${P(d.dueNow)} para hoje, de partidas que você jogou.` : null)),
  v('p5', (d) => (d.streak >= 2 ? `Sequência de ${d.streak} dias. A sessão de hoje a mantém viva.` : null)),
  v('p6', (d) => {
    const extra = extraSteps(d);
    return extra ? fit(`Primeiro os erros graves, depois ${extra}.`, PREHEADER_MAX) : null;
  }),
];

const opener: VariantPool = [
  v('o1', (d) =>
    d.freshBlunders > 1
      ? `Suas últimas partidas somaram <b>${countOf(d.freshBlunders, ['erro grave novo', 'erros graves novos'], 'pt')}</b>. Cada um é um padrão que você pode corrigir antes que ele te custe de novo.`
      : d.freshBlunders === 1
        ? 'Suas últimas partidas somaram um erro grave novo. É pouco, mas conta.'
        : 'Nenhuma partida nova desde ontem. Uma ou duas partidas hoje dão material novo para amanhã.',
  ),
  v('o2', (d) =>
    d.dueNow > 0
      ? `<b>${P(d.dueNow)}</b> das suas próprias partidas ${d.dueNow === 1 ? 'volta' : 'voltam'} hoje. Corrija um e ele volta mais tarde, com um intervalo cada vez maior, até o lance sair no automático.`
      : null,
  ),
  v('o3', (d) =>
    d.featured
      ? `Em uma das suas partidas você jogou <b>${esc(d.featured.playedSan)}</b> no lance ${d.featured.moveNumber}. Havia algo melhor, e está na sua fila de hoje.`
      : null,
  ),
  v('o4', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `Hoje é rapidinho: corrija <b>${P(n)}</b> e seu treino do dia está feito.` : null;
  }),
  v('o5', (d) => {
    const r = d.recent;
    if (!r || r.gamesYesterday <= 0 || r.blundersYesterday !== 0) return null;
    return r.gamesYesterday === 1
      ? 'Ontem você jogou uma partida e ela não somou nenhum erro grave novo à sua fila. É assim que tem que ser.'
      : `Ontem você jogou <b>${countOf(r.gamesYesterday, ['partida', 'partidas'], 'pt')}</b> e nenhuma somou um erro grave novo à sua fila. É assim que tem que ser.`;
  }),
  v('o6', (d) =>
    d.featured?.openingName
      ? `A fila de hoje inclui um erro grave de uma das suas partidas de <b>${esc(d.featured.openingName)}</b>.`
      : null,
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Pare de adiar a sua evolução. Dez minutos hoje valem mais que duas horas no próximo domingo.'),
  v('c2', () => 'Pouco e todo dia é como os padrões fixam. Dez minutos bastam.'),
  v('c3', (d) => (d.streak >= 2 ? `Você está numa sequência de ${d.streak} dias. Hoje ela continua.` : null)),
  v('c4', () => 'Antes de cada lance hoje: xeques, capturas, ameaças. Depois decida.'),
  v('c5', (d) =>
    d.gamesGoal > 0
      ? `Depois jogue ${d.gamesGoal === 1 ? 'sua partida' : `suas ${d.gamesGoal} partidas`}. O que escapar ali vira um erro grave para corrigir aqui.`
      : null,
  ),
  v('c6', () => 'Repetição espaçada só funciona se você aparecer. Hoje conta.'),
];

export const dailyPlanPt: DailyPlanCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Plano de hoje',
  cta: 'Começar o plano de hoje',
  stats: { toTrain: 'Erros graves para corrigir', due: 'Pendentes na sua fila', games: 'Partidas para jogar' },
};
