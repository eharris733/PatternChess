// Portuguese common copy (pt-BR, você). Terms follow the app's pt catalog
// (src/i18n/pt.json): "sequência", "protetor de sequência", "erros graves",
// "partidas". See en.ts for what each field is.
import type { CommonCopy } from './en';

export const commonPt: CommonCopy = {
  greeting: (name) => (name ? `Oi, ${name},` : 'Oi,'),
  signOff: 'Elliot',
  footerWhy: 'Você recebe este e-mail porque os lembretes de treino estão ativados na sua conta do PatternChess.',
  footerSettingsLink: 'Escolha quais e-mails você recebe',
  footerJoin: 'ou',
  footerUnsubscribeLink: 'cancele a inscrição com um clique',
  footerSettingsText: 'Escolha quais e-mails você recebe',
  footerUnsubscribeText: 'Cancelar inscrição',
  postalAddress: 'EH Solutions LLC, 2592 Mass Ave, Cambridge, MA 02140',

  plan: {
    train: (positions) => `corrija ${positions}`,
    play: (games) => `jogue ${games}`,
    then: ' e depois ',
  },
  nouns: {
    position: ['erro grave', 'erros graves'],
    game: ['partida', 'partidas'],
    day: ['dia', 'dias'],
  },

  blocks: {
    dayStreak: (days) => (days === 1 ? 'dia de sequência' : 'dias de sequência'),
    streakFreeze: ['protetor de sequência', 'protetores de sequência'],
    freezesBanked: (n, freezes) => `${freezes} ${n === 1 ? 'guardado' : 'guardados'}: se você perder um dia, sua sequência continua.`,
    streakText: (days, freezes) => `Sequência: ${days} ${days === 1 ? 'dia' : 'dias'}${freezes ? ` (${freezes})` : ''}`,
    freeze: ['protetor guardado', 'protetores guardados'],
    eventsTitle: 'Torneios perto de você',
    eventsIntro: (place) => `Torneios presenciais em ${place} nas próximas duas semanas.`,
    eventsAll: (place) => `Todos os torneios em ${place}`,
  },
};
