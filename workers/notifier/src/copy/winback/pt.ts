// winback copy, Brazilian Portuguese (você). A translation of en.ts: same
// steps, slots and variant ids, same data conditions. No guilt, no pitches:
// nothing is lost while they're away, and saying so is true.

import { v, type VariantPool } from '../variants';
import { countOf, esc, num } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import { shortDate, type WinbackCopy } from './en';

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');
/** Mastery counts keep "posição": they include openings and endgames. */
const PM = (n: number) => countOf(n, ['posição', 'posições'], 'pt');
const D = (n: number) => countOf(n, ['dia', 'dias'], 'pt');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

const DAY_MONTH = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** 'YYYY-MM-DD' → '28 de novembro'; null exactly when en's shortDate is. */
function date(iso: string | null | undefined): string | null {
  if (!iso || !shortDate(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAY_MONTH.format(new Date(Date.UTC(y, m - 1, d)));
}

const queue = (d: EmailData) => d.winback?.queueNow ?? d.dueNow;

// --- step 1: the queue grew ---------------------------------------------------

const step1 = {
  subject: [
    v('s11', (d) => (queue(d) > 0 ? `${P(queue(d))} ${one(queue(d), 'pronto', 'prontos')} quando você quiser` : 'Seus erros graves estão prontos quando você quiser')),
    v('s12', (d) => (d.winback?.newSinceLeft ? `${countOf(d.winback.newSinceLeft, ['erro grave novo', 'erros graves novos'], 'pt')} das suas últimas partidas` : null)),
    v('s13', (d) => (d.winback && d.winback.queueNow > d.winback.queueWhenLeft ? `Sua fila cresceu para ${d.winback.queueNow}` : null)),
    v('s14', () => 'Retomando de onde você parou'),
  ] as VariantPool,
  preheader: [
    v('p11', () => 'Dez minutos bastam para retomar o ritmo.'),
    v('p12', (d) => (d.winback ? `${D(d.winback.daysAway)} desde a sua última sessão. Tudo o que você treinou continua lá.` : null)),
    v('p13', () => 'Nada do que você aprendeu se perdeu.'),
  ] as VariantPool,
  opener: [
    v('o11', (d) =>
      queue(d) > 0
        ? `<b>${P(queue(d))}</b> das suas próprias partidas ${one(queue(d), 'está', 'estão')} esperando. Nada zera enquanto você está fora: cada um mantém seu lugar na escada.`
        : 'Seus erros graves estão exatamente onde você os deixou. Nada zera enquanto você está fora: cada um mantém seu lugar na escada.',
    ),
    v('o12', (d) => {
      const w = d.winback;
      if (!w || w.queueNow <= w.queueWhenLeft) return null;
      const n = w.newSinceLeft ?? 0;
      const fresh = n ? `, incluindo ${n === 1 ? '1 novo' : `${num(n, 'pt')} novos`} de partidas que você jogou desde então` : '';
      return `Da última vez que você treinou, havia <b>${w.queueWhenLeft}</b> ${one(w.queueWhenLeft, 'erro grave pendente', 'erros graves pendentes')}. Agora ${one(w.queueNow, 'é', 'são')} <b>${w.queueNow}</b>${fresh}. Uma sessão curta diminui esse número.`;
    }),
    v('o13', (d) =>
      d.winback?.newSinceLeft
        ? `Você jogou desde a sua última sessão, e essas partidas somaram <b>${countOf(d.winback.newSinceLeft, ['erro grave novo', 'erros graves novos'], 'pt')}</b> à sua fila. Erros recentes são os melhores para treinar: você ainda lembra da partida.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c11', () => 'Dez minutos hoje já bastam.'),
    v('c12', () => 'Comece com três erros graves e veja como se sente.'),
    v('c13', () => 'Sessões curtas são o que fixa os padrões. Uma hoje coloca você de volta no ritmo.'),
  ] as VariantPool,
};

// --- step 2: one position from their games --------------------------------------

const step2 = {
  subject: [
    v('s21', () => 'Um erro grave das suas partidas'),
    v('s22', (d) => (d.featured ? `Você jogou ${d.featured.playedSan} aqui. Consegue achar algo melhor?` : null)),
    v('s23', (d) => {
      const name = d.featured?.openingName;
      if (!name) return null;
      const s = `Um erro grave das suas partidas de ${name}`;
      return s.length <= 70 ? s : 'Um erro grave de uma das suas aberturas';
    }),
    v('s24', () => 'Uma rapidinha das suas partidas'),
  ] as VariantPool,
  preheader: [
    v('p21', () => 'Uma posição, um lance. Leva um minuto.'),
    v('p22', (d) => {
      const day = date(d.featured?.gameDate);
      return day ? `De uma partida que você jogou em ${day}.` : null;
    }),
    v('p23', () => 'Volte aos poucos, com um lance só.'),
  ] as VariantPool,
  opener: [
    v('o21', (d) =>
      d.featured
        ? 'Aqui vai uma das suas próprias partidas para voltar com calma. Uma posição, um lance.'
        : `Sua fila tem <b>${P(queue(d))}</b> das suas próprias partidas. Escolha um, encontre o lance e pronto, você está de volta.`,
    ),
    v('o22', (d) => {
      const f = d.featured;
      if (!f?.timeControl) return null;
      const day = date(f.gameDate);
      return `Isso apareceu numa partida de ${esc(f.timeControl)}${day ? ` em ${day}` : ''}. Havia um lance mais forte que <b>${esc(f.playedSan)}</b>, e ele está esperando na sua fila.`;
    }),
    v('o23', (d) =>
      d.featured
        ? `No lance ${d.featured.moveNumber} de uma das suas partidas, você jogou <b>${esc(d.featured.playedSan)}</b>. Dê outra olhada.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c21', () => 'Resolva e o resto da sua fila fica a um clique.'),
    v('c22', () => 'Se um erro grave corrigido virar cinco, ótimo. Se ficar em um, também conta.'),
    v('c23', (d) =>
      queue(d) > 1 ? `Mais ${P(queue(d) - 1)} ${one(queue(d) - 1, 'espera', 'esperam')} logo atrás, quando você quiser.` : null,
    ),
  ] as VariantPool,
};

// --- step 3: progress that's waiting ---------------------------------------------

const step3 = {
  subject: [
    v('s31', () => 'Seu progresso continua aqui'),
    v('s32', (d) =>
      d.winback?.nearMastery
        ? `${PM(d.winback.nearMastery)} a uma revisão de ${one(d.winback.nearMastery, 'ser dominada', 'serem dominadas')}`
        : null,
    ),
    v('s33', (d) => (d.winback?.mastered ? `Você já domina ${PM(d.winback.mastered)}` : null)),
  ] as VariantPool,
  preheader: [
    v('p31', () => 'Tudo o que você treinou está exatamente onde você deixou.'),
    v('p32', (d) =>
      d.winback?.nearMasteryDue
        ? `${d.winback.nearMasteryDue} delas ${one(d.winback.nearMasteryDue, 'está pendente', 'estão pendentes')} agora.`
        : null,
    ),
    v('p33', () => 'Algumas respostas certas fazem elas subirem.'),
  ] as VariantPool,
  opener: [
    v('o31', (d) => {
      const n = d.winback?.nearMastery ?? 0;
      if (n > 0) {
        return `<b>${PM(n)}</b> ${one(n, 'está', 'estão')} a uma revisão certa de ${one(n, 'ser dominada', 'serem dominadas')}. Acerte de primeira e ${one(n, 'ela vai', 'elas vão')} para o intervalo de manutenção de oito semanas.`;
      }
      return 'Cada posição que você treinou continua no seu degrau. Nada caiu enquanto você estava fora: uma posição só desce quando você erra.';
    }),
    v('o32', (d) => {
      const w = d.winback;
      if (!w?.mastered) return null;
      const near = w.nearMastery > 0 ? `, e mais ${w.nearMastery} ${one(w.nearMastery, 'está', 'estão')} a uma revisão disso` : '';
      return `Até agora você domina <b>${PM(w.mastered)}</b> das suas próprias partidas${near}. São padrões que você já vê sem pensar.`;
    }),
    v('o33', (d) =>
      d.winback?.nearMasteryDue
        ? `<b>${PM(d.winback.nearMasteryDue)}</b> no último degrau antes do domínio ${one(d.winback.nearMasteryDue, 'está pendente', 'estão pendentes')} agora mesmo. Cada acerto de primeira manda uma para o intervalo de manutenção de oito semanas.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c31', () => 'Dez minutos bastam para subir algumas delas.'),
    v('c32', () => 'Comece pelo que estiver no topo da sua fila.'),
    v('c33', (d) => (queue(d) > 0 ? `No total, ${P(queue(d))} ${one(queue(d), 'pendente', 'pendentes')}.` : null)),
  ] as VariantPool,
};

// --- step 4: should I stop emailing? (plain, founder style) -----------------------

const step4 = {
  subject: [
    v('s41', () => 'Devo parar de te mandar e-mails?'),
    v('s42', () => 'Quer que eu pause estes e-mails?'),
    v('s43', () => 'Uma pergunta rápida sobre estes e-mails'),
  ] as VariantPool,
  preheader: [
    v('p41', () => 'Um clique e os lembretes param. Sem ressentimentos.'),
    v('p42', () => 'Posso continuar, posso parar. Você decide.'),
  ] as VariantPool,
  opener: [
    v('o41', (d) =>
      d.winback
        ? `Você não treina há ${D(d.winback.daysAway)}, e eu não quero lotar sua caixa de entrada com lembretes de que você não precisa.`
        : 'Faz um tempo que você não treina, e eu não quero lotar sua caixa de entrada com lembretes de que você não precisa.',
    ),
    v('o42', () => 'O xadrez tem suas fases. Se esta não é uma fase de treino, tudo bem, e prefiro perguntar a ficar insistindo.'),
    v('o43', (d) =>
      d.winback
        ? `Já faz ${D(d.winback.daysAway)} desde a sua última sessão, então vou direto ao ponto: você ainda quer esses lembretes?`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c41', () => 'De qualquer forma, obrigado por treinar com o PatternChess.'),
    v('c42', () => 'De qualquer forma, boa sorte na sua próxima partida.'),
    v('c43', () => 'Se algo atrapalhou, eu gostaria de saber. Responda este e-mail e ele chega direto para mim.'),
  ] as VariantPool,
};

export const winbackPt: WinbackCopy = {
  steps: { 1: step1, 2: step2, 3: step3, 4: step4 },
  label: { 1: 'Retome o ritmo', 2: 'Das suas partidas', 3: 'Seu progresso', 4: '' },
  cta: { 1: 'Treinar dez minutos', 2: 'Voltar a treinar', 3: 'Continuar de onde parou' },
  pauseLine: (pauseHref) =>
    `Se quiser uma pausa, <a href="${pauseHref}">pause os lembretes</a> com um clique. Sua fila e seu progresso ficam exatamente como estão, e você pode reativar os lembretes no seu perfil quando quiser.`,
  keepLine: (trainHref) =>
    `Quer continuar recebendo? Então não precisa fazer nada. E, se estiver a fim, <a href="${trainHref}">dez minutos de treino</a> estão esperando.`,
};
