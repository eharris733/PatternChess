// confirm copy, Brazilian Portuguese (você). A translation of en.ts: same
// slots and variant ids.
import { v, type VariantPool } from '../variants';
import type { ConfirmCopy } from './en';

const subject: VariantPool = [
  v('s1', () => 'Confirme seu e-mail no PatternChess'),
  v('s2', () => 'Um clique para ativar seus lembretes do PatternChess'),
];

const preheader: VariantPool = [
  v('p1', () => 'Um clique e seus lembretes de treino ficam ativados.'),
  v('p2', () => 'Confirme este endereço e seu plano diário começa a chegar aqui.'),
];

export const confirmPt: ConfirmCopy = {
  slots: { subject, preheader },
  label: 'Confirme seu e-mail',
  body: 'Confirme este endereço e o PatternChess vai te avisar quando houver erros graves das suas partidas para corrigir, além de um relatório semanal do seu progresso.',
  ignore: 'Se você não pediu isso, ignore este e-mail e nada mais será enviado.',
  cta: 'Confirmar meu e-mail',
};
