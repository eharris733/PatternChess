// Feature 9 copy, Brazilian Portuguese: one short reaction to the latest
// games. Strings are HTML, numbers come formatted. No guilt on a rough day.
import type { RecentCopy } from './en';

export const recentPt: RecentCopy = {
  timeControl: {
    bullet: 'bullet',
    blitz: 'blitz',
    rapid: 'rápido',
    classical: 'clássico',
    daily: 'por correspondência',
    correspondence: 'por correspondência',
  },
  roughDay: (blunders, games) =>
    `Ontem foi um dia difícil: ${blunders} em ${games}. Cada um já é uma posição do seu próprio jogo, e treinar essas posições é como elas param de aparecer.`,
  ratingUp: (tc, gain, now) =>
    `Seu rating de ${tc} subiu <b>${gain}</b> esta semana, para ${now}. O treino está aparecendo nas suas partidas.`,
  roughButUp: (blunders, games, tc, gain) =>
    `Ontem foi um dia difícil: ${blunders} em ${games}. Mesmo assim, seu rating de ${tc} sobe <b>${gain}</b> na semana, e essas posições já estão na sua fila.`,
  // en.ts declares these pairs `as const` (literal types), hence the casts.
  blunder: ['erro grave', 'erros graves'] as unknown as RecentCopy['blunder'],
  game: ['partida', 'partidas'] as unknown as RecentCopy['game'],
};
