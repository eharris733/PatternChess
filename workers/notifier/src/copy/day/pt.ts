// Day-of-week lines (feature 10), Brazilian Portuguese. A translation of
// en.ts: same days, same number of lines per day (rotation stays comparable).
import { countOf } from '../../templates/format';
import type { DayCopy } from './en';

const P = (n: number) => countOf(n, ['erro grave', 'erros graves'], 'pt');

export const dayPt: DayCopy = {
  lines: {
    1: [
      'Semana nova. Uma sessão curta hoje dá o ritmo dos outros seis dias.',
      'É segunda-feira, o dia mais fácil para começar uma sequência. Corrigir os erros graves de hoje é um bom primeiro passo.',
    ],
    2: [],
    3: ['Meio da semana. Se os últimos dias escaparam, hoje é um bom momento para retomar.'],
    4: [],
    5: [
      'Sexta-feira. Se você vai jogar no fim de semana, os erros graves de hoje são o aquecimento.',
      'O fim de semana é quando mais se joga. Zere sua fila hoje e jogue com os padrões frescos.',
    ],
    6: ['Sábado é um bom dia para uma partida mais longa. O que escapar nela vira um erro grave para corrigir.'],
    7: ['Último dia da semana. Treine hoje e a semana termina com uma sessão.'],
  },
  subject: {
    1: (positions) => `Semana nova: ${P(positions)} para começar`,
    5: (positions) => `${P(positions)} antes das partidas do fim de semana`,
    7: (positions) => `Feche a semana: ${P(positions)} ${positions === 1 ? 'pendente' : 'pendentes'}`,
  },
};
