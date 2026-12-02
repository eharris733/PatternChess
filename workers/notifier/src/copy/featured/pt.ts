// The "your own position" section, Brazilian Portuguese. Never mention the
// best move here.
import type { FeaturedCopy } from './en';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const featuredPt: FeaturedCopy = {
  question: (san) => `Aqui você jogou ${san}. O que era melhor?`,
  // en.ts declares `side` with `as const` (literal 'White' | 'Black'), hence the cast.
  side: { white: 'brancas', black: 'pretas' } as unknown as FeaturedCopy['side'],
  toMove: (side) => `Jogam as ${side}`,
  move: (n) => `lance ${n}`,
  date: (iso) => {
    const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
    return m && MONTHS[Number(m[2]) - 1] ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null;
  },
  alt: (side, move, opening) =>
    `Posição de uma das suas partidas${opening ? ` (${opening})` : ''}: jogam as ${side}, lance ${move}.`,
  link: 'Encontre o lance mais forte',
  textLabel: 'Sua posição',
};
