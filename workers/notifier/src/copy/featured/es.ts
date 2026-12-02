// The "your own position" section, Spanish. Never mention the best move here.
import type { FeaturedCopy } from './en';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

export const featuredEs: FeaturedCopy = {
  question: (san) => `Aquí jugaste ${san}. ¿Qué era mejor?`,
  // en.ts declares `side` with `as const` (literal 'White' | 'Black'), hence the cast.
  side: { white: 'blancas', black: 'negras' } as unknown as FeaturedCopy['side'],
  toMove: (side) => `Juegan ${side}`,
  move: (n) => `jugada ${n}`,
  date: (iso) => {
    const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
    return m && MONTHS[Number(m[2]) - 1] ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null;
  },
  alt: (side, move, opening) =>
    `Posición de una de tus partidas${opening ? ` (${opening})` : ''}: juegan ${side}, jugada ${move}.`,
  link: 'Encuentra la jugada más fuerte',
  textLabel: 'Tu posición',
};
