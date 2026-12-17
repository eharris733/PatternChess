// milestone copy, Brazilian Portuguese (você). A translation of en.ts: same
// sets, slots and variant ids, same data conditions. Achievement titles and
// descriptions come from the app as they are (the app's achievements are
// English-only for now). Terms follow the app's pt catalog: "erros graves"
// for path rungs, "posição dominada" for mastery (it counts openings and
// endgames too), "trilha", "degrau", "conquistas", "sequência".

import { v, type VariantPool } from '../variants';
import { countOf, esc } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import type { MilestoneCopy } from './en';

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

const m = (d: EmailData) => d.milestone;
const count = (d: EmailData, fallback: number) => m(d)?.count ?? fallback;
/** As the app's rarityLabel: '12%', '2,5%', 'menos de 1%'. */
const pct = (p: number) => (p < 1 ? 'menos de 1%' : `${(p >= 10 ? Math.round(p) : Math.round(p * 10) / 10).toLocaleString('pt-BR')}%`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** After a noun: 'só 2,5%' / 'menos de 1%'. */
const only = (p: number) => (p < 1 ? 'menos de 1%' : `só ${pct(p)}`);
const Only = (p: number) => cap(only(p));
const rarity = (d: EmailData) => (m(d)?.rarityPct != null && m(d)!.rarityPct! > 0 ? m(d)!.rarityPct! : null);

function streakLine(n: number): string {
  if (n >= 100) return 'Cem dias. É um hábito que a maioria dos jogadores nunca chega a construir.';
  if (n >= 30) return 'Um mês aparecendo todo dia. Padrões que você vê com essa frequência viram reflexo.';
  return 'Uma semana inteira. Mais ou menos agora, treinar começa a fazer parte do dia.';
}

const firstMastered = {
  subject: [
    v('sm1', () => 'Sua primeira posição dominada'),
    v('sm2', (d) => (m(d)?.position ? `Lance ${m(d)!.position!.moveNumber}, ${m(d)!.position!.playedSan}: dominada` : null)),
    v('sm3', () => 'Uma posição das suas partidas agora está dominada'),
  ] as VariantPool,
  preheader: [
    v('pm1', () => 'Resolvida de primeira em quatro revisões seguidas, com intervalos cada vez maiores.'),
    v('pm2', () => 'A primeira de muitas. Essa agora é sua.'),
  ] as VariantPool,
  opener: [
    v('om1', () =>
      'Você dominou sua primeira posição: quatro acertos de primeira seguidos, cada revisão mais espaçada que a anterior. É o método funcionando.',
    ),
    v('om2', (d) => {
      const p = m(d)?.position;
      if (!p) return null;
      const opening = p.openingName ? ` (${esc(p.openingName)})` : '';
      return `No lance ${p.moveNumber} de uma das suas partidas${opening}, você jogou <b>${esc(p.playedSan)}</b>. Agora você encontrou o lance mais forte em quatro revisões seguidas, com intervalos cada vez maiores, então ela está dominada.`;
    }),
  ] as VariantPool,
  closer: [
    v('cm1', () => 'Ela volta a cada oito semanas para continuar afiada. O resto da sua fila sobe pela mesma escada.'),
    v('cm2', (d) => (rarity(d) != null ? `${cap(pct(rarity(d)!))} dos jogadores do PatternChess já dominaram uma posição.` : null)),
    v('cm3', () => 'Uma já foi. Cada posição da sua fila pode chegar aqui do mesmo jeito.'),
  ] as VariantPool,
};

const pathRung = {
  subject: [
    v('sr1', (d) => `${P(count(d, 10))} ${one(count(d, 10), 'treinado', 'treinados')}`),
    v('sr2', (d) => `Um novo degrau na sua trilha: ${count(d, 10)} erros graves`),
    v('sr3', (d) => `Você acabou de passar de ${count(d, 10)} erros graves treinados`),
  ] as VariantPool,
  preheader: [
    v('pr1', (d) => (m(d)?.nextAt ? `Próximo degrau: ${m(d)!.nextAt} erros graves.` : 'Sua trilha tem um novo degrau.')),
    v('pr2', () => 'Cada um deles saiu das suas próprias partidas.'),
  ] as VariantPool,
  opener: [
    v('or1', (d) => `Você treinou <b>${P(count(d, 10))}</b> das suas próprias partidas. É um novo degrau na sua trilha.`),
    v('or2', (d) =>
      `${count(d, 10)} erros graves, cada um de uma partida que você jogou de verdade, e cada um revisto até a resposta ser sua. É um novo degrau na sua trilha.`,
    ),
    v('or3', (d) => {
      const x = m(d);
      if (!x?.count || !x.nextAt) return null;
      return `<b>${x.count}</b> erros graves treinados, um novo degrau na sua trilha. O próximo é em ${x.nextAt}, a ${P(x.nextAt - x.count)} daqui.`;
    }),
  ] as VariantPool,
  closer: [
    v('cr1', () => 'Veja o que você desbloqueou na sua trilha.'),
    v('cr2', () => 'Cada erro grave que você corrige no plano do dia move a trilha, então ela continua subindo enquanto você continuar aparecendo.'),
  ] as VariantPool,
};

const streak = {
  subject: [
    v('sk1', (d) => `${count(d, 7)} dias seguidos`),
    v('sk2', (d) => `Uma sequência de ${count(d, 7)} dias`),
    v('sk3', (d) => (count(d, 7) >= 30 ? `${count(d, 7)} dias seguidos de treino` : null)),
  ] as VariantPool,
  preheader: [
    v('pk1', (d) => `${count(d, 7)} dias de treino, um atrás do outro.`),
    v('pk2', (d) => (m(d)?.nextAt ? `Próxima parada: ${m(d)!.nextAt} dias.` : null)),
    v('pk3', () => 'Cada um desses dias contou.'),
  ] as VariantPool,
  opener: [
    v('ok1', (d) => `Você treinou <b>${count(d, 7)} dias seguidos</b>. ${streakLine(count(d, 7))}`),
    v('ok2', (d) => {
      const longest = d.streakFacts?.longest;
      if (!longest || longest > count(d, 7)) return null;
      return `<b>${count(d, 7)} dias seguidos</b>, sua maior sequência até agora. ${streakLine(count(d, 7))}`;
    }),
  ] as VariantPool,
  closer: [
    v('ck1', (d) => (m(d)?.nextAt ? `Próxima parada: ${m(d)!.nextAt} dias.` : 'Continue assim.')),
    v('ck2', (d) => (rarity(d) != null ? `${cap(pct(rarity(d)!))} dos jogadores do PatternChess chegaram até aqui.` : null)),
    v('ck3', (d) =>
      d.streakFreezes > 0
        ? `Você tem ${countOf(d.streakFreezes, ['protetor de sequência guardado', 'protetores de sequência guardados'], 'pt')} para o dia em que a vida atrapalhar.`
        : null,
    ),
  ] as VariantPool,
};

const rareAchievement = {
  subject: [
    v('sa1', (d) => `Conquista desbloqueada: ${m(d)?.title ?? m(d)?.label ?? 'uma rara'}`),
    v('sa2', (d) => (m(d)?.title && rarity(d) != null ? `${m(d)!.title}: ${only(rarity(d)!)} dos jogadores têm` : null)),
    v('sa3', (d) => (m(d)?.title ? `Você ganhou ${m(d)!.title}` : null)),
  ] as VariantPool,
  preheader: [
    v('pa1', (d) => `${m(d)?.title ?? m(d)?.label ?? 'Uma conquista rara'} já está no seu perfil.`),
    v('pa2', (d) => (rarity(d) != null ? `${Only(rarity(d)!)} dos jogadores do PatternChess têm essa conquista.` : null)),
  ] as VariantPool,
  opener: [
    v('oa1', (d) => {
      const x = m(d);
      const title = esc(x?.title ?? x?.label ?? 'uma conquista rara');
      const what = x?.description ? ` (${esc(x.description.replace(/\.$/, ''))})` : '';
      return `Você desbloqueou <b>${title}</b>${what}.`;
    }),
    v('oa2', (d) => {
      const x = m(d);
      if (!x?.title || rarity(d) == null) return null;
      return `Você desbloqueou <b>${esc(x.title)}</b>. ${Only(rarity(d)!)} dos jogadores que treinam no PatternChess têm essa conquista.`;
    }),
  ] as VariantPool,
  closer: [
    v('ca1', (d) => {
      const r = rarity(d);
      if (r == null) return 'Poucos jogadores têm esta.';
      return r < 1 ? 'Menos de 1 em cada 100 jogadores tem esta.' : `Isso coloca você entre os ${pct(r)} dos jogadores que a têm.`;
    }),
    v('ca2', () => 'A lista completa, com quantos jogadores têm cada uma, está na sua página de conquistas.'),
  ] as VariantPool,
};

const generic = {
  subject: [v('sg1', () => 'Um novo marco')] as VariantPool,
  preheader: [v('pg1', () => 'Seu treino está rendendo.')] as VariantPool,
  opener: [v('og1', () => 'Você acabou de alcançar um novo marco. Seu treino está rendendo.')] as VariantPool,
  closer: [v('cg1', () => 'Continue assim.')] as VariantPool,
};

export const milestonePt: MilestoneCopy = {
  sets: { 'first-mastered': firstMastered, 'path-rung': pathRung, streak, 'rare-achievement': rareAchievement, generic },
  label: 'Marco',
  cta: {
    'first-mastered': 'Ver suas posições dominadas',
    'path-rung': 'Ver sua trilha',
    streak: 'Continuar assim',
    'rare-achievement': 'Ver suas conquistas',
    generic: 'Ver seu progresso',
  },
  boardCaption: (p) => `Lance ${p.moveNumber}${p.openingName ? ` · ${p.openingName}` : ''} · dominada`,
  boardAlt: 'Sua primeira posição dominada',
  name: {
    'first-mastered': () => 'Primeira posição dominada',
    'path-rung': (n) => `${n} erros graves treinados`,
    streak: (n) => `Sequência de ${n} dias`,
    'rare-achievement': (title) => title,
  },
  detail: {
    'first-mastered': () => 'Resolvida de primeira em quatro revisões seguidas.',
    'path-rung': (_n, next) => (next ? `Um novo degrau na sua trilha. Próximo: ${next}.` : 'O degrau mais alto da sua trilha.'),
    streak: (n) => `${n} dias seguidos de treino.`,
    'rare-achievement': (description) => description,
  },
};
