// welcome copy, Spanish (neutral Latin American, tú). A translation of en.ts:
// same slots and variant ids (the stats key), same data conditions. A note
// from Elliot in the first person; "bienvenido/a" is avoided (gendered).

import { v, type VariantPool } from '../variants';
import { countOf, planLine } from '../../templates/format';
import { fit, todaysCount } from '../snippets';
import type { WelcomeCopy } from './en';

const SUBJECT_MAX = 70;

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');
const G = (n: number) => countOf(n, ['partida', 'partidas'], 'es');

const subject: VariantPool = [
  v('s1', () => 'Tu primer plan de PatternChess está listo'),
  v('s2', (d) => (d.dueNow > 0 ? `Ya estás dentro: ${P(d.dueNow)} de tus partidas para corregir` : null)),
  v('s3', () => 'Te doy la bienvenida a PatternChess'),
  v('s4', () => 'Diez minutos al día, a partir de tus propias partidas'),
  v('s5', (d) => (d.firstName ? fit(`${d.firstName}, tu primer plan está listo`, SUBJECT_MAX) : null)),
  v('s6', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    if (n <= 0) return null;
    return n === 1 ? 'Tu primer error grave, de tus propias partidas' : `Tus primeros ${P(n)}, de tus propias partidas`;
  }),
];

const preheader: VariantPool = [
  v('p1', () => 'Unos pocos errores graves al día de tus propias partidas. Ese es todo el truco.'),
  v('p2', (d) => {
    const n = todaysCount(d.positionsGoal, d.dueNow);
    return n > 0 ? `${P(d.dueNow)} de tus partidas para corregir. Empieza con ${n}.` : null;
  }),
  v('p3', () => 'Cada error vuelve cada vez más espaciado, hasta que la jugada correcta te sale sola.'),
  v('p4', (d) =>
    d.gamesGoal > 0 ? `Corrige ${P(d.positionsGoal)} y juega ${G(d.gamesGoal)} al día. Ese es el plan.` : `Corrige ${P(d.positionsGoal)} al día. Ese es el plan.`,
  ),
  v('p5', () => 'Una nota corta para que le saques el máximo provecho.'),
];

const opener: VariantPool = [
  v(
    'o1',
    (d) =>
      `Gracias por registrarte. Tus partidas ya muestran lo que necesitas corregir, así que PatternChess las convierte en un plan diario: <b>${planLine(d)}</b>.`,
  ),
  v('o2', (d) => `Soy Elliot y hago PatternChess. Gracias por registrarte. Tu plan diario: <b>${planLine(d)}</b>.`),
  v('o3', (d) =>
    d.dueNow > 0
      ? `Gracias por registrarte. Revisamos tus partidas y encontramos <b>${P(d.dueNow)}</b>, ${d.dueNow === 1 ? 'un momento en el que' : 'momentos en los que'} había una jugada mejor. ${d.dueNow === 1 ? 'Ahora es tu cola de entrenamiento.' : 'Ahora forman tu cola de entrenamiento.'}`
      : null,
  ),
  v(
    'o4',
    () =>
      'Gracias por registrarte. Cada error grave de tu plan sale de una partida que jugaste, así que los patrones que entrenas son los que de verdad te vas a encontrar.',
  ),
];

const how: VariantPool = [
  v(
    'h1',
    () =>
      'Resuelve un error grave al primer intento y vuelve a los 3 días, luego a los 5 y luego a los 7. Si fallas, lo vuelves a ver mañana. Con cuatro aciertos limpios, cuenta como dominado.',
  ),
  v('h2', () => 'Cada error grave vuelve el día 1, 3, 5 y 7, cada vez más espaciado, hasta que la jugada correcta te sale sola.'),
  v('h3', () => 'La rutina que te sugiero: primero los errores graves, después juega. Tus partidas nuevas alimentan la cola de mañana.'),
  v('h4', (d) => {
    const p = d.plan;
    if (!p || (p.openings.goal <= 0 && p.endgames.goal <= 0)) return null;
    const parts: string[] = [];
    if (p.openings.goal > 0)
      parts.push(`${countOf(p.openings.goal, ['repaso de apertura', 'repasos de apertura'], 'es')} de líneas donde saliste de la teoría`);
    if (p.endgames.goal > 0) parts.push(`${countOf(p.endgames.goal, ['final', 'finales'], 'es')} para jugar`);
    return `Tu plan también incluye ${parts.join(' y ')}. La misma idea: tus partidas, tus puntos débiles.`;
  }),
];

const emails: VariantPool = [
  v(
    'e1',
    () =>
      'Te enviaré un recordatorio corto los días que tengas entrenamiento pendiente, y un resumen de tu progreso los domingos. Si es demasiado, cámbialo con los enlaces al final de cualquier correo.',
  ),
  v(
    'e2',
    () =>
      'Los días que tengas errores graves pendientes te mando un recordatorio corto, y los domingos un resumen de tu semana. ¿Demasiados correos? Los enlaces del final lo cambian con un clic.',
  ),
  v(
    'e3',
    () =>
      'Espera una nota corta los días que tengas entrenamiento pendiente y un resumen cada domingo. Puedes cambiar cualquiera de los dos desde el final de cualquier correo.',
  ),
];

const closer: VariantPool = [
  v('c1', () => 'Suerte en tu próxima partida.'),
  v(
    'c2',
    () =>
      'Una pregunta, si tienes un minuto: ¿qué te está costando partidas ahora mismo? Responde a este correo y cuéntamelo. Me llega directamente a mí.',
  ),
  v('c3', () => 'Si algo es confuso o no funciona, responde a este correo. Me llega directamente a mí.'),
  v(
    'c4',
    () =>
      '¿Qué quieres corregir primero: aperturas, táctica, finales, apuros de tiempo? Responde y cuéntamelo. Me ayuda a decidir qué construir después.',
  ),
];

export const welcomeEs: WelcomeCopy = {
  slots: { subject, preheader, opener, how, emails, closer },
  label: 'Bienvenida',
  cta: 'Empezar el plan de hoy',
  discord: 'PatternChess también tiene un Discord, con un problema nuevo cada día y un canal para compartir tus errores graves. Al entrar desbloqueas un logro.',
  discordCta: 'Entrar al Discord',
};
