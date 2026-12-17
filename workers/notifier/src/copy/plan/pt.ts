// The plan section + plan sentence, Brazilian Portuguese. Step titles and
// queue words match the app's pt catalog (src/i18n/pt.json plan.*).
import type { PlanCopy } from './en';

// Local helper (templates/format.ts imports this folder through planLine).
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

export const planPt: PlanCopy = {
  lesson: {
    title: 'Lição de hoje',
    next: (course, day, lesson) => `${course} · Dia ${day}: ${lesson}`,
    done: (course) => `${course}: feito por hoje`,
  },
  train: (n) => `Corrija ${plural(n, 'erro grave', 'erros graves')}`,
  openings: (n) => `Revise ${plural(n, 'abertura', 'aberturas')}`,
  endgames: (n) => `Jogue ${plural(n, 'final', 'finais')}`,
  play: (n) => `Jogue ${plural(n, 'partida', 'partidas')}`,
  progress: (done, goal) => `${Math.min(done, goal)}/${goal} hoje`,
  done: 'Feito',
  inQueue: (n) => `${n.toLocaleString('pt-BR')} na fila`,
  queueClear: 'Fila vazia: pratique adiantado',
  playLocked: 'Desbloqueia quando seu plano estiver concluído.',
  line: {
    positions: (n) => plural(n, 'erro grave', 'erros graves'),
    openings: (n) => plural(n, 'revisão de abertura', 'revisões de abertura'),
    endgames: (n) => plural(n, 'final', 'finais'),
    games: (n) => plural(n, 'partida', 'partidas'),
    join: (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}` : parts.join('')),
  },
};
