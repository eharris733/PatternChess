// welcome copy, Brazilian Portuguese (você). A translation of en.ts: same
// slots and variant ids (the stats key), same data conditions. A note from
// Elliot in the first person ("Obrigado" agrees with him).

import { v, type VariantPool } from '../variants';
import { countOf, planLine } from '../../templates/format';
import { fit, todaysCount } from '../snippets';
import type { WelcomeCopy } from './en';

const SUBJECT_MAX = 70;

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');
const G = (n: number) => countOf(n, ['partida', 'partidas'], 'pt');

const subject: VariantPool = [
  v('s1', () => 'Seu primeiro plano no PatternChess está pronto'),
  v('s2', (d) => (d.dueNow > 0 ? `Boas-vindas! Suas partidas renderam ${P(d.dueNow)} para corrigir` : null)),
  v('s3', () => 'Boas-vindas ao PatternChess, do Elliot'),
  v('s4', () => 'Dez minutos por dia, a partir das suas próprias partidas'),
  v('s5', (d) => (d.firstName ? fit(`${d.firstName}, seu primeiro plano está pronto`, SUBJECT_MAX) : null)),
  v('s6', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    if (n <= 0) return null;
    return n === 1 ? 'Seu primeiro erro grave, das suas próprias partidas' : `Seus primeiros ${P(n)}, das suas próprias partidas`;
  }),
];

const preheader: VariantPool = [
  v('p1', () => 'Corrija alguns erros graves das suas próprias partidas por dia. O segredo é só esse.'),
  v('p2', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `${P(d.dueNow)} das suas partidas, ${d.dueNow === 1 ? 'com' : 'cada um com'} um lance melhor. Comece com ${n}.` : null;
  }),
  v('p3', () => 'Cada erro volta com um intervalo cada vez maior, até o lance certo sair no automático.'),
  v('p4', (d) =>
    d.gamesGoal > 0
      ? `Corrija ${P(d.positionsGoal)} e jogue ${G(d.gamesGoal)} por dia. Esse é o plano.`
      : `Corrija ${P(d.positionsGoal)} por dia. Esse é o plano.`,
  ),
  v('p5', () => 'Um recado rápido para você aproveitar ao máximo.'),
];

const opener: VariantPool = [
  v(
    'o1',
    (d) =>
      `Obrigado por se cadastrar. Suas partidas já mostram o que você precisa corrigir, então o PatternChess as transforma num plano diário: <b>${planLine(d)}</b>.`,
  ),
  v('o2', (d) => `Sou o Elliot e faço o PatternChess. Obrigado por se cadastrar. Seu plano diário: <b>${planLine(d)}</b>.`),
  v('o3', (d) =>
    d.dueNow > 0
      ? `Obrigado por se cadastrar. Analisamos suas partidas e encontramos <b>${P(d.dueNow)}</b>: ${d.dueNow === 1 ? 'um momento' : 'momentos'} em que havia um lance melhor. ${d.dueNow === 1 ? 'Agora ele é a sua fila de treino.' : 'Agora eles formam a sua fila de treino.'}`
      : null,
  ),
  v(
    'o4',
    () =>
      'Obrigado por se cadastrar. Cada erro grave do seu plano vem de uma partida que você jogou, então os padrões que você treina são os que vai encontrar de verdade.',
  ),
];

const how: VariantPool = [
  v(
    'h1',
    () =>
      'Corrija um erro grave na primeira tentativa e ele volta em 3 dias, depois em 5, depois em 7. Se errar, você o vê de novo amanhã. Quatro acertos seguidos e ele conta como dominado.',
  ),
  v('h2', () => 'Cada erro grave volta no dia 1, 3, 5 e 7, com um intervalo cada vez maior, até o lance certo sair no automático.'),
  v('h3', () => 'A rotina que eu sugiro: primeiro os erros graves, depois jogue. Suas partidas novas alimentam a fila de amanhã.'),
  v('h4', (d) => {
    const p = d.plan;
    if (!p || (p.openings.goal <= 0 && p.endgames.goal <= 0)) return null;
    const parts: string[] = [];
    if (p.openings.goal > 0)
      parts.push(`${countOf(p.openings.goal, ['revisão de abertura', 'revisões de abertura'], 'pt')} de linhas em que você saiu da teoria`);
    if (p.endgames.goal > 0) parts.push(`${countOf(p.endgames.goal, ['final', 'finais'], 'pt')} para jogar`);
    return `Seu plano também tem ${parts.join(' e ')}. A mesma ideia: suas partidas, seus pontos fracos.`;
  }),
];

const emails: VariantPool = [
  v(
    'e1',
    () =>
      'Vou te mandar um lembrete curto nos dias em que você tiver treino pendente, e um relatório de progresso aos domingos. Se for demais, mude isso pelos links no fim de qualquer e-mail.',
  ),
  v(
    'e2',
    () =>
      'Nos dias em que houver erros graves pendentes eu mando um lembrete curto, e aos domingos um resumo da sua semana. Muitos e-mails? Os links no final mudam isso com um clique.',
  ),
  v(
    'e3',
    () =>
      'Espere um recado curto nos dias com treino pendente e um relatório todo domingo. Você pode mudar qualquer um dos dois pelo fim de qualquer e-mail.',
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Boa sorte na sua próxima partida.'),
  v(
    'c2',
    () =>
      'Uma pergunta, se você tiver um minuto: o que anda te custando partidas agora? Responda este e-mail e me conte. Chega direto para mim.',
  ),
  v('c3', () => 'Se algo estiver confuso ou quebrado, responda este e-mail. Chega direto para mim.'),
  v(
    'c4',
    () =>
      'O que você quer corrigir primeiro: aberturas, tática, finais, falta de tempo? Responda e me conte. Isso me ajuda a decidir o que construir a seguir.',
  ),
];

export const welcomePt: WelcomeCopy = {
  slots: { subject, preheader, opener, how, emails, closer },
  label: 'Boas-vindas',
  cta: 'Começar o plano de hoje',
  discord: 'O PatternChess também tem um Discord, com um problema novo todo dia e um canal para compartilhar seus erros graves. Ao entrar, você desbloqueia uma conquista.',
  discordCta: 'Entrar no Discord',
};
