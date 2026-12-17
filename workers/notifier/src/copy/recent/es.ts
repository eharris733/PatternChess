// Feature 9 copy, Spanish: one short reaction to the latest games. Strings are
// HTML, numbers come formatted. No guilt on a rough day.
import type { RecentCopy } from './en';

export const recentEs: RecentCopy = {
  timeControl: {
    bullet: 'bullet',
    blitz: 'blitz',
    rapid: 'rápidas',
    classical: 'clásicas',
    daily: 'por correspondencia',
    correspondence: 'por correspondencia',
  },
  roughDay: (blunders, games) =>
    `Ayer fue un día difícil: ${blunders} en ${games}. Cada uno ya está en tu cola, y corregirlos es como dejan de aparecer.`,
  ratingUp: (tc, gain, now) =>
    `Tu rating de ${tc} subió <b>${gain}</b> esta semana, hasta ${now}. El entrenamiento se nota en tus partidas.`,
  roughButUp: (blunders, games, tc, gain) =>
    `Ayer fue un día difícil: ${blunders} en ${games}. Aun así, tu rating de ${tc} sube <b>${gain}</b> en la semana, y esos errores ya están en tu cola.`,
  // en.ts declares these pairs `as const` (literal types), hence the casts.
  blunder: ['error grave', 'errores graves'] as unknown as RecentCopy['blunder'],
  game: ['partida', 'partidas'] as unknown as RecentCopy['game'],
};
