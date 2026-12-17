// ready copy, Brazilian Portuguese (você). A translation of en.ts: same slots
// and variant ids (the stats key), same data conditions.

import { v, type VariantPool } from '../variants';
import { countOf, esc } from '../../templates/format';
import { fit, shortDate, todaysCount } from '../snippets';
import type { EmailData } from '../../templates/types';
import type { ReadyCopy } from './en';

const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

const DAY_MONTH = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** 'YYYY-MM-DD' → '28 de novembro'; null exactly when en's shortDate is. */
function date(iso: string | null | undefined): string | null {
  if (!iso || !shortDate(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAY_MONTH.format(new Date(Date.UTC(y, m - 1, d)));
}

const first = (d: EmailData) => todaysCount(d.positionsGoal, d.dueNow);

const subject: VariantPool = [
  v('s1', (d) => `${countOf(d.dueNow, ['erro grave', 'erros graves'], 'pt')} das suas partidas, ${one(d.dueNow, 'pronto', 'prontos')} para treinar`),
  v('s2', (d) =>
    d.featured ? fit(`Lance ${d.featured.moveNumber}: você jogou ${d.featured.playedSan}. Havia algo melhor.`, SUBJECT_MAX) : null,
  ),
  v('s3', (d) => {
    const n = first(d);
    if (n <= 0) return null;
    return n === 1 ? 'Seu primeiro erro grave está pronto' : `Seus primeiros ${P(n)} estão prontos`;
  }),
  v('s4', (d) =>
    d.featured?.openingName ? fit(`Um erro grave das suas partidas de ${d.featured.openingName} te espera`, SUBJECT_MAX) : null,
  ),
  v('s5', (d) => (d.dueNow > 0 ? `Encontramos ${P(d.dueNow)} que ${one(d.dueNow, 'vale', 'valem')} uma segunda olhada` : null)),
  v('s6', () => 'Cinco minutos e sua primeira sessão está feita'),
];

const preheader: VariantPool = [
  v('p1', () => 'Sua primeira sessão leva uns cinco minutos.'),
  v('p2', (d) => (first(d) > 0 ? `Comece com ${first(d)}. Cada um volta com um intervalo maior, até fixar.` : null)),
  v('p3', (d) => {
    const f = d.featured;
    const day = f ? date(f.gameDate) : null;
    if (!f || !f.timeControl || !day) return null;
    return fit(`Da sua partida de ${f.timeControl} em ${day}. Encontre o lance que passou despercebido.`, PREHEADER_MAX);
  }),
  v('p4', () => 'Cada erro grave vem de uma partida que você jogou.'),
  v('p5', () => 'Suas partidas foram analisadas. Veja o que elas revelaram.'),
];

const opener: VariantPool = [
  v(
    'o1',
    (d) =>
      `Analisamos suas partidas e encontramos <b>${P(d.dueNow)}</b>: ${one(d.dueNow, 'um momento', 'momentos')} em que um lance mudou a partida. Cada um volta no dia 1, 3, 7 e 21, até o lance certo sair no automático.`,
  ),
  v(
    'o2',
    (d) =>
      `Suas partidas foram analisadas e renderam <b>${P(d.dueNow)}</b>: ${one(d.dueNow, 'um momento', 'momentos')} em que havia um lance mais forte do que o que você jogou. ${one(d.dueNow, 'Ele já está', 'Eles já estão')} na sua fila de treino.`,
  ),
  v('o3', (d) => {
    const f = d.featured;
    if (!f) return null;
    const day = date(f.gameDate);
    const game = f.timeControl ? `da sua partida de ${esc(f.timeControl)}` : 'de uma das suas partidas';
    return `Aqui vai um para começar, ${game}${day ? ` de ${day}` : ''}, lance ${f.moveNumber}. Você jogou <b>${esc(f.playedSan)}</b>. Dê outra olhada.`;
  }),
  v(
    'o4',
    (d) =>
      `Cada erro grave na sua fila é um momento das suas próprias partidas em que havia um lance melhor. Por enquanto ${one(d.dueNow, 'é', 'são')} <b>${P(d.dueNow)}</b>, e chegam mais cada vez que você joga.`,
  ),
  v(
    'o5',
    (d) =>
      `<b>${P(d.dueNow)}</b> das suas partidas ${one(d.dueNow, 'está pronto', 'estão prontos')}. Corrija um de primeira e ele volta em 3 dias, depois em 7, depois em 21. Se errar, você o vê de novo amanhã.`,
  ),
];

const closer: VariantPool = [
  v('c1', (d) => `Comece com ${P(first(d))}. E o dia de hoje está feito.`),
  v('c2', (d) => (first(d) > 0 ? `Hoje ${one(first(d), 'é', 'são')} só ${P(first(d))}.` : null)),
  v('c3', (d) => (first(d) > 0 ? `Corrija ${P(first(d))} hoje. A fila cresce a partir daí.` : null)),
  v('c4', () => 'Vá com calma em cada um. Xeques, capturas, ameaças, e só então jogue.'),
];

export const readyPt: ReadyCopy = {
  slots: { subject, preheader, opener, closer },
  label: 'Seus erros graves estão prontos',
  cta: 'Corrigir o primeiro',
};
