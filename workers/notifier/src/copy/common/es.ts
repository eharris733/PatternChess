// Spanish common copy (neutral Latin American Spanish, tú). Terms follow the
// app's es catalog (src/i18n/es.json): "racha", "protector de racha",
// "errores graves", "partidas". See en.ts for what each field is.
import type { CommonCopy } from './en';

export const commonEs: CommonCopy = {
  greeting: (name) => (name ? `Hola, ${name}:` : 'Hola:'),
  signOff: 'Elliot',
  footerWhy: 'Recibes este correo porque tienes activados los recordatorios de entrenamiento en tu cuenta de PatternChess.',
  footerSettingsLink: 'Elige qué correos recibes',
  footerJoin: 'o',
  footerUnsubscribeLink: 'date de baja con un clic',
  footerSettingsText: 'Elige qué correos recibes',
  footerUnsubscribeText: 'Darse de baja',
  postalAddress: 'EH Solutions LLC, 2592 Mass Ave, Cambridge, MA 02140',

  plan: {
    train: (positions) => `corrige ${positions}`,
    play: (games) => `juega ${games}`,
    then: ' y luego ',
  },
  nouns: {
    position: ['error grave', 'errores graves'],
    game: ['partida', 'partidas'],
    day: ['día', 'días'],
  },

  blocks: {
    dayStreak: (days) => (days === 1 ? 'día de racha' : 'días de racha'),
    streakFreeze: ['protector de racha', 'protectores de racha'],
    freezesBanked: (n, freezes) => `${freezes} ${n === 1 ? 'guardado' : 'guardados'}: si te saltas un día, tu racha sigue.`,
    streakText: (days, freezes) => `Racha: ${days} ${days === 1 ? 'día' : 'días'}${freezes ? ` (${freezes})` : ''}`,
    freeze: ['protector guardado', 'protectores guardados'],
    eventsTitle: 'Torneos cerca de ti',
    eventsIntro: (place) => `Torneos presenciales en ${place} en las próximas dos semanas.`,
    eventsAll: (place) => `Todos los torneos en ${place}`,
  },
};
