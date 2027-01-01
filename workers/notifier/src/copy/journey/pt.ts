// The journey line (audit row 3.7), Portuguese (pt-BR). A translation of en.ts.
import { num } from '../../templates/format';
import type { JourneyCopy } from './en';

export const journeyPt: JourneyCopy = {
  rentOne: (estate, gold) => `Seu ${estate} tem ${num(gold, 'pt')} de ouro esperando. Ele paga quando você treina.`,
  rentMany: (gold) => `Suas propriedades têm ${num(gold, 'pt')} de ouro esperando. Elas pagam quando você treina.`,
  toJump: (gold) => `Faltam ${num(gold, 'pt')} de ouro para o seu próximo salto no mapa.`,
  jumpReady: 'Você já tem o ouro para o seu próximo salto no mapa.',
  firstJump: 'Seu primeiro salto no mapa é grátis.',
};
