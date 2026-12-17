// winback copy, Spanish (neutral Latin American, tú). A translation of en.ts:
// same steps, slots and variant ids, same data conditions. No guilt, no
// pitches: nothing is lost while they're away, and saying so is true.

import { v, type VariantPool } from '../variants';
import { countOf, esc, num } from '../../templates/format';
import type { EmailData } from '../../templates/types';
import { shortDate, type WinbackCopy } from './en';

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');
/** Mastery counts every kind (openings and endgames too), so it stays "posiciones". */
const M = (n: number) => countOf(n, ['posición', 'posiciones'], 'es');
const D = (n: number) => countOf(n, ['día', 'días'], 'es');
const one = <T>(n: number, a: T, b: T) => (n === 1 ? a : b);

const DAY_MONTH = new Intl.DateTimeFormat('es', { timeZone: 'UTC', day: 'numeric', month: 'long' });
/** 'YYYY-MM-DD' → '28 de noviembre'; null exactly when en's shortDate is. */
function date(iso: string | null | undefined): string | null {
  if (!iso || !shortDate(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAY_MONTH.format(new Date(Date.UTC(y, m - 1, d)));
}

const queue = (d: EmailData) => d.winback?.queueNow ?? d.dueNow;

// --- step 1: the queue grew ---------------------------------------------------

const step1 = {
  subject: [
    v('s11', (d) => (queue(d) > 0 ? `${P(queue(d))} ${one(queue(d), 'listo', 'listos')} cuando quieras` : 'Tus errores graves te esperan cuando quieras')),
    v('s12', (d) => (d.winback?.newSinceLeft ? `${countOf(d.winback.newSinceLeft, ['error grave nuevo', 'errores graves nuevos'], 'es')} de tus últimas partidas` : null)),
    v('s13', (d) => (d.winback && d.winback.queueNow > d.winback.queueWhenLeft ? `Tu cola creció a ${d.winback.queueNow}` : null)),
    v('s14', () => 'Retomando donde lo dejaste'),
  ] as VariantPool,
  preheader: [
    v('p11', () => 'Diez minutos bastan para recuperar el ritmo.'),
    v('p12', (d) => (d.winback ? `${D(d.winback.daysAway)} desde tu última sesión. Todo lo que entrenaste sigue ahí.` : null)),
    v('p13', () => 'Nada de lo que aprendiste se ha perdido.'),
  ] as VariantPool,
  opener: [
    v('o11', (d) =>
      queue(d) > 0
        ? `<b>${P(queue(d))}</b> de tus propias partidas te ${one(queue(d), 'espera', 'esperan')}. Nada se reinicia mientras no estás: cada uno conserva su lugar en la escalera.`
        : 'Tus errores graves están justo donde los dejaste. Nada se reinicia mientras no estás: cada uno conserva su lugar en la escalera.',
    ),
    v('o12', (d) => {
      const w = d.winback;
      if (!w || w.queueNow <= w.queueWhenLeft) return null;
      const n = w.newSinceLeft ?? 0;
      const fresh = n ? `, ${n === 1 ? 'incluido 1 nuevo' : `incluidos ${num(n, 'es')} nuevos`} de partidas que jugaste desde entonces` : '';
      return `La última vez que entrenaste tenías <b>${w.queueWhenLeft}</b> ${one(w.queueWhenLeft, 'error grave pendiente', 'errores graves pendientes')}. Ahora tienes <b>${w.queueNow}</b>${fresh}. Una sesión corta reduce ese número.`;
    }),
    v('o13', (d) =>
      d.winback?.newSinceLeft
        ? `Jugaste desde tu última sesión, y esas partidas sumaron <b>${countOf(d.winback.newSinceLeft, ['error grave nuevo', 'errores graves nuevos'], 'es')}</b> a tu cola. Los errores recientes son los mejores para entrenar: todavía recuerdas la partida.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c11', () => 'Con diez minutos hoy es suficiente.'),
    v('c12', () => 'Empieza con tres errores graves y mira cómo te sientes.'),
    v('c13', () => 'Las sesiones cortas son las que fijan los patrones. Una hoy te pone otra vez en marcha.'),
  ] as VariantPool,
};

// --- step 2: one position from their games --------------------------------------

const step2 = {
  subject: [
    v('s21', () => 'Un error grave de tus partidas'),
    v('s22', (d) => (d.featured ? `Aquí jugaste ${d.featured.playedSan}. ¿Encuentras algo mejor?` : null)),
    v('s23', (d) => {
      const name = d.featured?.openingName;
      if (!name) return null;
      const s = `Un error grave de tus partidas de ${name}`;
      return s.length <= 70 ? s : 'Un error grave de una de tus aperturas';
    }),
    v('s24', () => 'Una rápida de tus partidas'),
  ] as VariantPool,
  preheader: [
    v('p21', () => 'Una posición, una jugada. Te lleva un minuto.'),
    v('p22', (d) => {
      const day = date(d.featured?.gameDate);
      return day ? `De una partida que jugaste el ${day}.` : null;
    }),
    v('p23', () => 'Vuelve poco a poco, con una sola jugada.'),
  ] as VariantPool,
  opener: [
    v('o21', (d) =>
      d.featured
        ? 'Aquí tienes una de tus propias partidas para volver con calma. Una posición, una jugada.'
        : `Tu cola tiene <b>${P(queue(d))}</b> de tus propias partidas. Elige uno, encuentra la jugada y ya estás de vuelta.`,
    ),
    v('o22', (d) => {
      const f = d.featured;
      if (!f?.timeControl) return null;
      const day = date(f.gameDate);
      return `Esto salió en una partida de ${esc(f.timeControl)}${day ? ` el ${day}` : ''}. Había una jugada más fuerte que <b>${esc(f.playedSan)}</b>, y te espera en tu cola.`;
    }),
    v('o23', (d) =>
      d.featured
        ? `En la jugada ${d.featured.moveNumber} de una de tus partidas jugaste <b>${esc(d.featured.playedSan)}</b>. Échale otro vistazo.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c21', () => 'Resuélvela y el resto de tu cola está a un clic.'),
    v('c22', () => 'Si un error grave se convierte en cinco, genial. Si se queda en uno, también cuenta.'),
    v('c23', (d) =>
      queue(d) > 1 ? `Detrás hay ${countOf(queue(d) - 1, ['error grave más', 'errores graves más'], 'es')} para cuando quieras.` : null,
    ),
  ] as VariantPool,
};

// --- step 3: progress that's waiting ---------------------------------------------

const step3 = {
  subject: [
    v('s31', () => 'Tu progreso sigue aquí'),
    v('s32', (d) =>
      d.winback?.nearMastery
        ? `${M(d.winback.nearMastery)} a un repaso de ${one(d.winback.nearMastery, 'dominarla', 'dominarlas')}`
        : null,
    ),
    v('s33', (d) => (d.winback?.mastered ? `Ya dominas ${M(d.winback.mastered)}` : null)),
  ] as VariantPool,
  preheader: [
    v('p31', () => 'Todo lo que entrenaste está justo donde lo dejaste.'),
    v('p32', (d) =>
      d.winback?.nearMasteryDue
        ? `${d.winback.nearMasteryDue} de ellas ${one(d.winback.nearMasteryDue, 'toca', 'tocan')} ahora.`
        : null,
    ),
    v('p33', () => 'Unas pocas respuestas correctas las hacen subir.'),
  ] as VariantPool,
  opener: [
    v('o31', (d) => {
      const n = d.winback?.nearMastery ?? 0;
      if (n > 0) {
        return `<b>${M(n)}</b> ${one(n, 'está', 'están')} a un repaso correcto de quedar ${one(n, 'dominada', 'dominadas')}. ${one(n, 'Aciértala', 'Aciértalas')} al primer intento y ${one(n, 'pasa', 'pasan')} al repaso de mantenimiento, cada ocho semanas.`;
      }
      return 'Cada posición que entrenaste sigue en su peldaño. Nada retrocedió mientras no estabas: una posición solo baja cuando la fallas.';
    }),
    v('o32', (d) => {
      const w = d.winback;
      if (!w?.mastered) return null;
      const near = w.nearMastery > 0 ? `, y ${w.nearMastery} más ${one(w.nearMastery, 'está', 'están')} a un repaso` : '';
      return `Hasta ahora dominas <b>${M(w.mastered)}</b> de tus propias partidas${near}. Son patrones que ya ves sin pensar.`;
    }),
    v('o33', (d) =>
      d.winback?.nearMasteryDue
        ? `<b>${M(d.winback.nearMasteryDue)}</b> en el último peldaño antes de dominarse ${one(d.winback.nearMasteryDue, 'toca', 'tocan')} ahora mismo. Cada acierto al primer intento manda una al repaso de mantenimiento de ocho semanas.`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c31', () => 'Diez minutos bastan para subir unas cuantas.'),
    v('c32', () => 'Empieza por lo que esté arriba en tu cola.'),
    v('c33', (d) => (queue(d) > 0 ? `En total, ${P(queue(d))} ${one(queue(d), 'pendiente', 'pendientes')}.` : null)),
  ] as VariantPool,
};

// --- step 4: should I stop emailing? (plain, founder style) -----------------------

const step4 = {
  subject: [
    v('s41', () => '¿Dejo de escribirte?'),
    v('s42', () => '¿Quieres que pause estos correos?'),
    v('s43', () => 'Una pregunta rápida sobre estos correos'),
  ] as VariantPool,
  preheader: [
    v('p41', () => 'Un clic y los recordatorios se detienen. Sin problema.'),
    v('p42', () => 'Puedo seguir, puedo parar. Tú decides.'),
  ] as VariantPool,
  opener: [
    v('o41', (d) =>
      d.winback
        ? `Llevas ${D(d.winback.daysAway)} sin entrenar, y no quiero llenarte el correo de recordatorios que no necesitas.`
        : 'Hace tiempo que no entrenas, y no quiero llenarte el correo de recordatorios que no necesitas.',
    ),
    v('o42', () => 'El ajedrez va por temporadas. Si esta no es de entrenar, no pasa nada, y prefiero preguntarte antes que seguir insistiendo.'),
    v('o43', (d) =>
      d.winback
        ? `Han pasado ${D(d.winback.daysAway)} desde tu última sesión, así que te pregunto directamente: ¿sigues queriendo estos recordatorios?`
        : null,
    ),
  ] as VariantPool,
  closer: [
    v('c41', () => 'Sea como sea, gracias por entrenar con PatternChess.'),
    v('c42', () => 'Sea como sea, suerte en tu próxima partida.'),
    v('c43', () => 'Si algo se interpuso, me gustaría saberlo. Responde a este correo y me llega directamente a mí.'),
  ] as VariantPool,
};

export const winbackEs: WinbackCopy = {
  steps: { 1: step1, 2: step2, 3: step3, 4: step4 },
  label: { 1: 'Retómalo', 2: 'De tus partidas', 3: 'Tu progreso', 4: '' },
  cta: { 1: 'Entrenar diez minutos', 2: 'Volver a entrenar', 3: 'Seguir donde lo dejaste' },
  pauseLine: (pauseHref) =>
    `Si quieres un descanso, <a href="${pauseHref}">pausa los recordatorios</a> con un clic. Tus errores graves y tu progreso se quedan tal cual, y puedes volver a activar los recordatorios desde tu perfil cuando quieras.`,
  keepLine: (trainHref) =>
    `¿Quieres seguir recibiéndolos? Entonces no tienes que hacer nada. Y si te animas, <a href="${trainHref}">diez minutos de entrenamiento</a> te esperan.`,
};
