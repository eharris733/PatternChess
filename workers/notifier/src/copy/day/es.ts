// Day-of-week lines (feature 10), Spanish. A translation of en.ts: same days,
// same number of lines per day (rotation stays comparable).
import { countOf } from '../../templates/format';
import type { DayCopy } from './en';

const P = (n: number) => countOf(n, ['error grave', 'errores graves'], 'es');

export const dayEs: DayCopy = {
  lines: {
    1: [
      'Semana nueva. Una sesión corta hoy marca el ritmo de los otros seis días.',
      'Es lunes, el día más fácil para empezar una racha. Corregir los errores graves de hoy es un buen primer paso.',
    ],
    2: [],
    3: ['Mitad de semana. Si los últimos días se te escaparon, hoy es un buen momento para retomarlo.'],
    4: [],
    5: [
      'Viernes. Si juegas partidas este fin de semana, los errores graves de hoy son el calentamiento.',
      'El fin de semana es cuando más se juega. Vacía tu cola hoy y juega con los patrones frescos.',
    ],
    6: ['El sábado es buen día para una partida más larga. Lo que se te escape en ella se convierte en un error grave para corregir.'],
    7: ['Último día de la semana. Entrena hoy y la semana termina con una sesión.'],
  },
  subject: {
    1: (positions) => `Semana nueva: corrige ${P(positions)} para empezarla`,
    5: (positions) => `Corrige ${P(positions)} antes de las partidas del fin de semana`,
    7: (positions) => `Cierra la semana: ${P(positions)} ${positions === 1 ? 'pendiente' : 'pendientes'}`,
  },
};
