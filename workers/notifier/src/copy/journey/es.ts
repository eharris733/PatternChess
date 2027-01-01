// The journey line (audit row 3.7), Spanish. A translation of en.ts.
import { num } from '../../templates/format';
import type { JourneyCopy } from './en';

export const journeyEs: JourneyCopy = {
  rentOne: (estate, gold) => `Tu ${estate} tiene ${num(gold, 'es')} de oro esperando. Se cobra cuando entrenas.`,
  rentMany: (gold) => `Tus propiedades tienen ${num(gold, 'es')} de oro esperando. Se cobra cuando entrenas.`,
  toJump: (gold) => `Te faltan ${num(gold, 'es')} de oro para tu próximo salto en el mapa.`,
  jumpReady: 'Ya tienes el oro para tu próximo salto en el mapa.',
  firstJump: 'Tu primer salto en el mapa es gratis.',
};
