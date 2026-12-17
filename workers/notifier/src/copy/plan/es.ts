// The plan section + plan sentence, Spanish. Step titles and queue words
// match the app's es catalog (src/i18n/es.json plan.*).
import type { PlanCopy } from './en';

// Local helper (templates/format.ts imports this folder through planLine).
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`;

export const planEs: PlanCopy = {
  lesson: {
    title: 'Lección de hoy',
    next: (course, day, lesson) => `${course} · Día ${day}: ${lesson}`,
    done: (course) => `${course}: hecho por hoy`,
  },
  train: (n) => `Corrige ${plural(n, 'error grave', 'errores graves')}`,
  openings: (n) => `Repasa ${plural(n, 'apertura', 'aperturas')}`,
  endgames: (n) => `Juega ${plural(n, 'final', 'finales')}`,
  play: (n) => `Juega ${plural(n, 'partida', 'partidas')}`,
  progress: (done, goal) => `${Math.min(done, goal)}/${goal} hoy`,
  done: 'Hecho',
  inQueue: (n) => `${n.toLocaleString('es')} en cola`,
  queueClear: 'Cola vacía: practica por adelantado',
  playLocked: 'Se desbloquea al completar tu plan.',
  line: {
    positions: (n) => plural(n, 'error grave', 'errores graves'),
    openings: (n) => plural(n, 'repaso de apertura', 'repasos de apertura'),
    endgames: (n) => plural(n, 'final', 'finales'),
    games: (n) => plural(n, 'partida', 'partidas'),
    join: (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts.join('')),
  },
};
